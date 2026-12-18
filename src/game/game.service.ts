import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Repository } from 'typeorm';
import { ChainService } from '../chain/chain.service';
import { PlayerEntity, RoomEntity, RoomStatus, UserEntity } from '../database/entities';
import { HouseService } from '../house/house.service';
import { roomView, userView, type RoomView, type UserView } from './views';

export interface LobbySlot {
  size: number;
  betAmount: string;
  room: RoomView | null;
}

export interface Lobby {
  slots: LobbySlot[];
  spinning: RoomView[];
}

@Injectable()
export class GameService {
  private readonly isHouse = (address: string) => this.house.isHouse(address);

  constructor(
    private readonly chain: ChainService,
    private readonly house: HouseService,
    @InjectRepository(RoomEntity) private readonly rooms: Repository<RoomEntity>,
    @InjectRepository(PlayerEntity) private readonly players: Repository<PlayerEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
  ) {}

  async lobby(): Promise<Lobby> {
    const [configs, open] = await Promise.all([
      this.chain.roomConfigs(),
      this.rooms.find({
        where: { status: In([RoomStatus.Waiting, RoomStatus.Running]) },
        relations: { players: true },
        order: { id: 'DESC' },
      }),
    ]);

    return {
      slots: configs.map((config) => {
        const room = open.find((candidate) => candidate.size === config.size && candidate.status === RoomStatus.Waiting);
        return {
          size: config.size,
          betAmount: config.betAmount.toString(),
          room: room ? roomView(room, this.isHouse) : null,
        };
      }),
      spinning: open.filter((room) => room.status === RoomStatus.Running).map((room) => roomView(room, this.isHouse)),
    };
  }

  async room(id: string): Promise<RoomView> {
    const room = await this.rooms.findOne({ where: { id }, relations: { players: true } });
    if (!room) throw new NotFoundException(`Room ${id} has not been indexed`);
    return roomView(room, this.isHouse);
  }

  async recent(limit: number): Promise<RoomView[]> {
    const rooms = await this.rooms.find({
      where: { status: RoomStatus.Done },
      relations: { players: true },
      order: { completedAt: 'DESC' },
      take: limit,
    });
    return rooms.map((room) => roomView(room, this.isHouse));
  }

  async player(address: string, limit: number): Promise<{ user: UserView; games: RoomView[] }> {
    const user = await this.users.findOneBy({ address });
    if (!user) throw new NotFoundException(`No games found for ${address}`);

    const seats = await this.players.find({
      where: { address },
      order: { joinedAt: 'DESC' },
      take: limit,
      select: { roomId: true },
    });
    const games = seats.length
      ? await this.rooms.find({
          where: { id: In(seats.map((seat) => seat.roomId)) },
          relations: { players: true },
          order: { id: 'DESC' },
        })
      : [];

    return { user: userView(user, this.isHouse), games: games.map((room) => roomView(room, this.isHouse)) };
  }

  async leaderboard(limit: number): Promise<UserView[]> {
    const users = await this.users.find({
      where: { gamesPlayed: MoreThan(0) },
      order: { winnings: 'DESC', gamesWon: 'DESC' },
      take: limit + this.house.status().wallets.length,
    });
    return users
      .filter((user) => !this.isHouse(user.address))
      .slice(0, limit)
      .map((user) => userView(user, this.isHouse));
  }
}
