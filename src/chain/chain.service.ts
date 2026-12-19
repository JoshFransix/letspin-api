import { Inject, Injectable } from '@nestjs/common';
import { Contract, Interface, JsonRpcProvider, Network } from 'ethers';
import { APP_CONFIG } from '../tokens';
import type { AppConfig } from '../config';
import { RoomStatus } from '../database/entities';
import { LETSPIN_ABI } from './abi';

const SEPOLIA = Network.from(11155111);
const CONFIG_TTL_MS = 5 * 60 * 1000;

// Contract enum: None, Open, Drawing, Settled, Refunded.
const STATUS_FROM_CHAIN: Record<number, RoomStatus> = {
  1: RoomStatus.Waiting,
  2: RoomStatus.Running,
  3: RoomStatus.Done,
  4: RoomStatus.Refunded,
};

export interface RoomConfig {
  size: number;
  betAmount: bigint;
}

export interface OnChainRoom {
  size: number;
  betAmount: bigint;
  status: RoomStatus;
  players: { address: string; character: number }[];
}

@Injectable()
export class ChainService {
  readonly provider: JsonRpcProvider;
  readonly contract: Contract;
  readonly iface = new Interface(LETSPIN_ABI);
  private configs?: { value: RoomConfig[]; fetchedAt: number };

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.provider = new JsonRpcProvider(config.chain.rpcUrl, SEPOLIA, { staticNetwork: SEPOLIA });
    this.contract = new Contract(config.chain.contractAddress, LETSPIN_ABI, this.provider);
  }

  get address(): string {
    return this.contract.target as string;
  }

  async roomConfigs(): Promise<RoomConfig[]> {
    if (this.configs && Date.now() - this.configs.fetchedAt < CONFIG_TTL_MS) return this.configs.value;

    const raw: { size: bigint; betAmount: bigint; active: boolean }[] = await this.contract.getRoomConfigs();
    const value = raw
      .filter((config) => config.active)
      .map((config) => ({ size: Number(config.size), betAmount: config.betAmount }))
      .sort((a, b) => a.size - b.size);

    this.configs = { value, fetchedAt: Date.now() };
    return value;
  }

  async room(roomId: bigint | string): Promise<OnChainRoom> {
    const room = await this.contract.getRoom(roomId);
    return {
      size: Number(room.size),
      betAmount: room.betAmount,
      status: STATUS_FROM_CHAIN[Number(room.status)],
      players: (room.players as string[]).map((address, seat) => ({
        address: address.toLowerCase(),
        character: Number(room.characters[seat]),
      })),
    };
  }
}
