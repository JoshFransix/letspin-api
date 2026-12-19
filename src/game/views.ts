import type { PlayerEntity, RoomEntity, UserEntity } from '../database/entities';
import { RoomStatus } from '../database/entities';

export type RoomPhase = 'waiting' | 'spinning' | 'settled' | 'refunded';

const PHASES: Record<RoomStatus, RoomPhase> = {
  [RoomStatus.Waiting]: 'waiting',
  [RoomStatus.Running]: 'spinning',
  [RoomStatus.Done]: 'settled',
  [RoomStatus.Refunded]: 'refunded',
};

export interface PlayerView {
  address: string;
  nickname: string;
  character: number;
  seat: number;
  isWinner: boolean;
  isHouse: boolean;
  joinedAt: Date;
  transactionHash: string;
}

export interface RoomView {
  id: string;
  size: number;
  betAmount: string;
  phase: RoomPhase;
  playerCount: number;
  players: PlayerView[];
  winner: string | null;
  payout: string | null;
  fee: string | null;
  vrfRequestId: string | null;
  vrfRequestTx: string | null;
  completedTx: string | null;
  createdAt: Date;
  startedAt: Date | null;
  requestedAt: Date | null;
  completedAt: Date | null;
}

export interface UserView {
  address: string;
  nickname: string | null;
  gamesPlayed: number;
  gamesWon: number;
  wagered: string;
  winnings: string;
  isHouse: boolean;
  lastPlayedAt: Date | null;
}

type IsHouse = (address: string) => boolean;

export function playerView(player: PlayerEntity, isHouse: IsHouse): PlayerView {
  return {
    address: player.address,
    nickname: player.nickname,
    character: player.character,
    seat: player.seat,
    isWinner: player.isWinner,
    isHouse: isHouse(player.address),
    joinedAt: player.joinedAt,
    transactionHash: player.transactionHash,
  };
}

export function roomView(room: RoomEntity, isHouse: IsHouse): RoomView {
  return {
    id: room.id,
    size: room.size,
    betAmount: room.betAmount,
    phase: PHASES[room.status],
    playerCount: room.playerCount,
    players: (room.players ?? []).sort((a, b) => a.seat - b.seat).map((player) => playerView(player, isHouse)),
    winner: room.winner,
    payout: room.payout,
    fee: room.fee,
    vrfRequestId: room.vrfRequestId,
    vrfRequestTx: room.vrfRequestTx,
    completedTx: room.completedTx,
    createdAt: room.createdAt,
    startedAt: room.startedAt,
    requestedAt: room.requestedAt,
    completedAt: room.completedAt,
  };
}

export function userView(user: UserEntity, isHouse: IsHouse): UserView {
  return {
    address: user.address,
    nickname: user.nickname,
    gamesPlayed: user.gamesPlayed,
    gamesWon: user.gamesWon,
    wagered: user.wagered,
    winnings: user.winnings,
    isHouse: isHouse(user.address),
    lastPlayedAt: user.lastPlayedAt,
  };
}
