import type { RoomConfig } from '../chain/chain.service';

const CHARACTERS = 10;

// Wallet i only ever sits in rooms with more than i + 1 seats: a human always takes the first seat.
export function targetBalance(walletIndex: number, configs: RoomConfig[], gasReserve: bigint): bigint {
  return configs
    .filter((config) => walletIndex < config.size - 1)
    .reduce((total, config) => total + config.betAmount + gasReserve, 0n);
}

export function seatsToFill(roomSize: number, playerCount: number): number {
  return Math.max(roomSize - playerCount, 0);
}

export function pickCharacters(taken: number[], count: number, random: () => number = Math.random): number[] {
  const free = Array.from({ length: CHARACTERS }, (_, id) => id).filter((id) => !taken.includes(id));
  const pool = free.length >= count ? free : Array.from({ length: CHARACTERS }, (_, id) => id);

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}
