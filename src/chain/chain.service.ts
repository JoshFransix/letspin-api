import { Inject, Injectable } from '@nestjs/common';
import { Contract, Interface, JsonRpcProvider, Network } from 'ethers';
import { APP_CONFIG } from '../tokens';
import type { AppConfig } from '../config';
import { SPIN_THE_WHEEL_ABI } from './abi';

const SEPOLIA = Network.from(11155111);
const CONFIG_TTL_MS = 5 * 60 * 1000;

export interface RoomConfig {
  size: number;
  betAmount: bigint;
}

export interface OnChainRoom {
  size: number;
  betAmount: bigint;
  status: number;
  playerCount: number;
  players: { address: string; character: number }[];
}

@Injectable()
export class ChainService {
  readonly provider: JsonRpcProvider;
  readonly contract: Contract;
  readonly iface = new Interface(SPIN_THE_WHEEL_ABI);
  private configs?: { value: RoomConfig[]; fetchedAt: number };

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.provider = new JsonRpcProvider(config.chain.rpcUrl, SEPOLIA, { staticNetwork: SEPOLIA });
    this.contract = new Contract(config.chain.contractAddress, SPIN_THE_WHEEL_ABI, this.provider);
  }

  get address(): string {
    return this.contract.target as string;
  }

  async roomConfigs(): Promise<RoomConfig[]> {
    if (this.configs && Date.now() - this.configs.fetchedAt < CONFIG_TTL_MS) return this.configs.value;

    const raw: { roomSize: bigint; betAmount: bigint; isActive: boolean }[] = await this.contract.getAllRoomConfigs();
    const value = raw
      .filter((config) => config.isActive)
      .map((config) => ({ size: Number(config.roomSize), betAmount: config.betAmount }))
      .sort((a, b) => a.size - b.size);

    this.configs = { value, fetchedAt: Date.now() };
    return value;
  }

  async room(roomId: bigint | string): Promise<OnChainRoom> {
    const [info, seats] = await Promise.all([
      this.contract.getRoomInfo(roomId),
      this.contract.getCaracterInRoom(roomId),
    ]);

    return {
      size: Number(info.roomSize),
      betAmount: info.betAmount,
      status: Number(info.status),
      playerCount: Number(info.currentPlayers),
      players: seats.map((seat: { wallet: string; character: bigint }) => ({
        address: seat.wallet.toLowerCase(),
        character: Number(seat.character),
      })),
    };
  }
}
