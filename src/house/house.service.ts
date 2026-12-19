import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Contract, HDNodeWallet, NonceManager, formatEther, parseEther } from 'ethers';
import { Repository } from 'typeorm';
import { ChainService } from '../chain/chain.service';
import type { AppConfig } from '../config';
import { RoomEntity, RoomStatus } from '../database/entities';
import { Loop } from '../loop';
import { APP_CONFIG } from '../tokens';
import { pickCharacters, seatsToFill, targetBalance } from './strategy';

const GAS_RESERVE = parseEther('0.002');
const FILL_INTERVAL_MS = 5_000;
const REBALANCE_INTERVAL_MS = 5 * 60_000;

interface HouseWallet {
  index: number;
  address: string;
  signer: NonceManager;
}

export interface HouseStatus {
  enabled: boolean;
  fillAfterSeconds: number;
  wallets: { address: string; balance: string }[];
}

@Injectable()
export class HouseService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HouseService.name);
  private readonly wallets: HouseWallet[];
  private readonly addresses: Set<string>;
  private readonly filling = new Set<string>();
  private readonly named = new Set<string>();
  private readonly balances = new Map<string, bigint>();
  private readonly loops: Loop[] = [];

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly chain: ChainService,
    @InjectRepository(RoomEntity) private readonly rooms: Repository<RoomEntity>,
  ) {
    const { mnemonic, walletCount } = config.house;
    this.wallets = mnemonic
      ? Array.from({ length: walletCount }, (_, index) => {
          const wallet = HDNodeWallet.fromPhrase(mnemonic, undefined, `m/44'/60'/0'/0/${index}`).connect(chain.provider);
          return { index, address: wallet.address.toLowerCase(), signer: new NonceManager(wallet) };
        })
      : [];
    this.addresses = new Set(this.wallets.map((wallet) => wallet.address));
  }

  onApplicationBootstrap() {
    if (!this.config.house.enabled) {
      this.logger.log('House is disabled');
      return;
    }
    this.logger.log(`House treasury is ${this.wallets[0].address}`);
    this.loops.push(
      new Loop(() => this.rebalance(), REBALANCE_INTERVAL_MS, this.logger),
      new Loop(() => this.fillWaitingRooms(), FILL_INTERVAL_MS, this.logger),
    );
  }

  onModuleDestroy() {
    this.loops.forEach((loop) => loop.stop());
  }

  isHouse(address: string): boolean {
    return this.addresses.has(address.toLowerCase());
  }

  status(): HouseStatus {
    return {
      enabled: this.config.house.enabled,
      fillAfterSeconds: this.config.house.fillAfterSeconds,
      wallets: this.wallets.map((wallet) => ({
        address: wallet.address,
        balance: formatEther(this.balances.get(wallet.address) ?? 0n),
      })),
    };
  }

  private async fillWaitingRooms() {
    const waiting = await this.rooms.find({ where: { status: RoomStatus.Waiting }, relations: { players: true } });
    const cutoff = Date.now() - this.config.house.fillAfterSeconds * 1000;

    for (const room of waiting) {
      if (this.filling.has(room.id)) continue;
      const humans = room.players.filter((player) => !this.isHouse(player.address));
      if (humans.length === 0) {
        if (room.players.length > 0) void this.abandon(room.id);
        continue;
      }
      if (Math.min(...humans.map((player) => player.joinedAt.getTime())) > cutoff) continue;
      void this.fill(room.id);
    }
  }

  // Every human left before the room filled, so take the house stakes back out.
  private async abandon(roomId: string) {
    this.filling.add(roomId);
    try {
      const room = await this.chain.room(roomId);
      if (room.status !== RoomStatus.Waiting) return;
      if (room.players.some((player) => !this.isHouse(player.address))) return;

      const seated = new Set(room.players.map((player) => player.address));
      const leaving = this.wallets.filter((wallet) => seated.has(wallet.address));
      const sent = await Promise.all(leaving.map((wallet) => (this.chain.contract.connect(wallet.signer) as Contract).leave(roomId)));
      this.logger.log(`Leaving abandoned room ${roomId} with ${leaving.length} house seat(s)`);
      await Promise.all(sent.map((tx) => tx.wait()));
    } catch (error) {
      this.logger.error(`Could not leave room ${roomId}: ${(error as Error).message}`);
    } finally {
      this.filling.delete(roomId);
    }
  }

  private async fill(roomId: string) {
    this.filling.add(roomId);
    try {
      // The index can lag the chain, so decide from the live room state.
      const room = await this.chain.room(roomId);
      if (room.status !== RoomStatus.Waiting) return;
      if (!room.players.some((player) => !this.isHouse(player.address))) return;

      const seats = seatsToFill(room.size, room.players.length);
      const seated = new Set(room.players.map((player) => player.address));
      const funded = await this.fundedWallets(room.betAmount + GAS_RESERVE);
      const takers = funded.filter((wallet) => !seated.has(wallet.address)).slice(0, seats);
      if (takers.length < seats) {
        this.logger.warn(`Room ${roomId} needs ${seats} house seat(s) but only ${takers.length} wallet(s) are funded`);
        return;
      }

      const characters = pickCharacters(
        room.players.map((player) => player.character),
        seats,
      );
      const sent = await Promise.all(
        takers.map((wallet, i) =>
          (this.chain.contract.connect(wallet.signer) as Contract).join(room.size, characters[i], { value: room.betAmount }),
        ),
      );
      this.logger.log(`Filling room ${roomId} with ${seats} house seat(s)`);
      await Promise.all(sent.map((tx) => tx.wait()));
    } catch (error) {
      this.logger.error(`Could not fill room ${roomId}: ${(error as Error).message}`);
    } finally {
      this.filling.delete(roomId);
    }
  }

  private async fundedWallets(minimum: bigint): Promise<HouseWallet[]> {
    const balances = await Promise.all(this.wallets.map((wallet) => this.chain.provider.getBalance(wallet.address)));
    return this.wallets.filter((wallet, i) => {
      this.balances.set(wallet.address, balances[i]);
      return balances[i] >= minimum;
    });
  }

  private async rebalance() {
    const configs = await this.chain.roomConfigs();
    await this.fundedWallets(0n);

    const [treasury, ...players] = this.wallets;
    let spare = (this.balances.get(treasury.address) ?? 0n) - targetBalance(0, configs, GAS_RESERVE);

    for (const wallet of players) {
      const target = targetBalance(wallet.index, configs, GAS_RESERVE);
      const balance = this.balances.get(wallet.address) ?? 0n;

      if (target > 0n && balance * 2n < target) {
        const topUp = target - balance;
        if (spare < topUp) {
          this.logger.warn(`Treasury ${treasury.address} is running low, send it Sepolia ETH to keep the house playing`);
          break;
        }
        await (await treasury.signer.sendTransaction({ to: wallet.address, value: topUp })).wait();
        spare -= topUp;
      } else if (balance > target * 2n + GAS_RESERVE) {
        // Winnings pile up in whichever wallet won, so return the excess to the treasury.
        const excess = balance - target - GAS_RESERVE;
        await (await wallet.signer.sendTransaction({ to: treasury.address, value: excess })).wait();
        spare += excess;
      }
    }

    await this.claimCredits();
    await this.ensureNicknames();
  }

  // Payouts a wallet could not take in the draw callback wait in the contract until claimed.
  private async claimCredits() {
    for (const wallet of this.wallets) {
      const owed: bigint = await this.chain.contract.credits(wallet.address);
      if (owed === 0n) continue;
      await (await (this.chain.contract.connect(wallet.signer) as Contract).claim()).wait();
      this.logger.log(`Claimed ${formatEther(owed)} ETH for ${wallet.address}`);
    }
  }

  private async ensureNicknames() {
    for (const wallet of this.wallets) {
      if (this.named.has(wallet.address)) continue;
      if ((this.balances.get(wallet.address) ?? 0n) < GAS_RESERVE) continue;

      const current: string = await this.chain.contract.nicknameOf(wallet.address);
      if (!current) {
        const contract = this.chain.contract.connect(wallet.signer) as Contract;
        await (await contract.setNickname(`House ${wallet.index + 1}`)).wait();
      }
      this.named.add(wallet.address);
    }
  }
}
