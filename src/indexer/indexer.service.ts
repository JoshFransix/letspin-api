import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { Log, LogDescription } from 'ethers';
import { DataSource, EntityManager } from 'typeorm';
import { ChainService } from '../chain/chain.service';
import type { AppConfig } from '../config';
import { IndexerStateEntity, PlayerEntity, RoomEntity, RoomStatus, UserEntity } from '../database/entities';
import { GameService } from '../game/game.service';
import { LiveGateway } from '../live/live.gateway';
import { Loop } from '../loop';
import { APP_CONFIG } from '../tokens';

const CURSOR = 'last_indexed_block';

export interface IndexerProgress {
  lastIndexedBlock: number | null;
  chainHead: number | null;
}

interface Context {
  log: Log;
  at: Date;
}

@Injectable()
export class IndexerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(IndexerService.name);
  private loop?: Loop;
  private progress: IndexerProgress = { lastIndexedBlock: null, chainHead: null };

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly chain: ChainService,
    private readonly dataSource: DataSource,
    private readonly game: GameService,
    private readonly live: LiveGateway,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.indexer.enabled) {
      this.logger.warn('Indexer is disabled');
      return;
    }
    this.loop = new Loop(() => this.step(), this.config.indexer.pollIntervalMs, this.logger);
  }

  onModuleDestroy() {
    this.loop?.stop();
  }

  status(): IndexerProgress {
    return this.progress;
  }

  private async step(): Promise<'more' | void> {
    const { batchSize, confirmations } = this.config.indexer;
    const head = (await this.chain.provider.getBlockNumber()) - confirmations;
    const cursor = await this.cursor();
    this.progress = { lastIndexedBlock: cursor, chainHead: head };
    if (cursor >= head) return;

    const fromBlock = cursor + 1;
    const toBlock = Math.min(cursor + batchSize, head);
    const logs = await this.chain.provider.getLogs({ address: this.chain.address, fromBlock, toBlock });
    const timestamps = await this.blockTimestamps(logs);

    const touched = new Set<string>();
    await this.dataSource.transaction(async (manager) => {
      for (const log of logs) {
        const event = this.chain.iface.parseLog(log);
        if (!event) continue;
        const roomId = await this.apply(manager, event, { log, at: timestamps.get(log.blockNumber)! });
        if (roomId) touched.add(roomId);
      }
      await manager.upsert(IndexerStateEntity, { key: CURSOR, value: String(toBlock) }, ['key']);
    });

    this.progress = { lastIndexedBlock: toBlock, chainHead: head };
    if (logs.length) this.logger.log(`Indexed ${logs.length} event(s) up to block ${toBlock}`);

    for (const roomId of touched) {
      this.live.publishRoom(await this.game.room(roomId));
    }
    return toBlock < head ? 'more' : undefined;
  }

  private async cursor(): Promise<number> {
    const state = await this.dataSource.getRepository(IndexerStateEntity).findOneBy({ key: CURSOR });
    return state ? Number(state.value) : this.config.chain.deploymentBlock - 1;
  }

  private async blockTimestamps(logs: Log[]): Promise<Map<number, Date>> {
    const numbers = [...new Set(logs.map((log) => log.blockNumber))];
    const blocks = await Promise.all(numbers.map((number) => this.chain.provider.getBlock(number)));
    return new Map(
      blocks.map((block, i) => {
        if (!block) throw new Error(`Block ${numbers[i]} is not available yet`);
        return [numbers[i], new Date(block.timestamp * 1000)];
      }),
    );
  }

  // Each batch commits atomically with the cursor, and handlers still tolerate a replayed event.
  private async apply(manager: EntityManager, event: LogDescription, context: Context): Promise<string | undefined> {
    const { args } = event;
    const roomId = event.name === 'NicknameSet' ? undefined : String(args.roomId);

    switch (event.name) {
      case 'RoomCreated':
        await manager
          .createQueryBuilder()
          .insert()
          .into(RoomEntity)
          .values({ id: roomId, size: Number(args.size), betAmount: args.betAmount.toString(), status: RoomStatus.Waiting, createdAt: context.at })
          .orIgnore()
          .execute();
        break;

      case 'PlayerJoined':
        await this.playerJoined(manager, roomId!, event, context);
        break;

      case 'PlayerLeft':
        await this.playerLeft(manager, roomId!, event);
        break;

      case 'DrawRequested':
        await manager.query(
          `UPDATE "rooms" SET "status" = $2, "startedAt" = COALESCE("startedAt", $3), "requestedAt" = $3, "vrfRequestId" = $4, "vrfRequestTx" = $5
           WHERE "id" = $1 AND "status" IN ($6, $2)`,
          [roomId, RoomStatus.Running, context.at, args.requestId.toString(), context.log.transactionHash, RoomStatus.Waiting],
        );
        break;

      case 'RoomSettled':
        await this.roomSettled(manager, roomId!, event, context);
        break;

      case 'RoomRefunded':
        await this.roomRefunded(manager, roomId!, context);
        break;

      case 'NicknameSet':
        await manager.upsert(UserEntity, { address: args.player.toLowerCase(), nickname: args.nickname }, ['address']);
        break;
    }
    return roomId;
  }

  private async playerJoined(manager: EntityManager, roomId: string, event: LogDescription, { log, at }: Context) {
    const { args } = event;
    const address = args.player.toLowerCase();
    const seat = Number(args.seat);
    const room = await manager.findOneByOrFail(RoomEntity, { id: roomId });

    const inserted = await manager
      .createQueryBuilder()
      .insert()
      .into(PlayerEntity)
      .values({
        roomId,
        address,
        character: Number(args.character),
        nickname: args.nickname || 'Anonymous',
        seat,
        transactionHash: log.transactionHash,
        joinedAt: at,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    if (inserted.raw.length === 0) return;

    await manager.update(RoomEntity, { id: roomId }, { playerCount: seat + 1 });
    await manager.query(
      `INSERT INTO "users" ("address", "nickname", "gamesPlayed", "wagered", "lastPlayedAt")
       VALUES ($1, $2, 1, $3, $4)
       ON CONFLICT ("address") DO UPDATE SET
         "gamesPlayed" = "users"."gamesPlayed" + 1,
         "wagered" = "users"."wagered" + EXCLUDED."wagered",
         "lastPlayedAt" = EXCLUDED."lastPlayedAt",
         "updatedAt" = now()`,
      [address, args.nickname || null, room.betAmount, at],
    );
  }

  // Mirrors the contract: the last seat moves into the one that was vacated.
  private async playerLeft(manager: EntityManager, roomId: string, event: LogDescription) {
    const address = event.args.player.toLowerCase();
    const seat = Number(event.args.seat);
    const room = await manager.findOneByOrFail(RoomEntity, { id: roomId });

    const removed = await manager.delete(PlayerEntity, { roomId, address });
    if (!removed.affected) return;

    const last = room.playerCount - 1;
    if (seat !== last) await manager.update(PlayerEntity, { roomId, seat: last }, { seat });
    await manager.update(RoomEntity, { id: roomId }, { playerCount: last });
    await this.uncount(manager, [address], room.betAmount);
  }

  private async roomSettled(manager: EntityManager, roomId: string, event: LogDescription, { log, at }: Context) {
    const { args } = event;
    const winner = args.winner.toLowerCase();

    const settled = await manager.update(
      RoomEntity,
      { id: roomId, status: RoomStatus.Running },
      { status: RoomStatus.Done, winner, payout: args.payout.toString(), fee: args.fee.toString(), completedTx: log.transactionHash, completedAt: at },
    );
    if (!settled.affected) return;

    await manager.update(PlayerEntity, { roomId, address: winner }, { isWinner: true });
    await manager.query(
      `UPDATE "users" SET "gamesWon" = "gamesWon" + 1, "winnings" = "winnings" + $2, "updatedAt" = now() WHERE "address" = $1`,
      [winner, args.payout.toString()],
    );
  }

  // A refunded room never happened as far as player stats go.
  private async roomRefunded(manager: EntityManager, roomId: string, { log, at }: Context) {
    const refunded = await manager.update(
      RoomEntity,
      { id: roomId, status: RoomStatus.Running },
      { status: RoomStatus.Refunded, completedTx: log.transactionHash, completedAt: at },
    );
    if (!refunded.affected) return;

    const room = await manager.findOneOrFail(RoomEntity, { where: { id: roomId }, relations: { players: true } });
    await this.uncount(
      manager,
      room.players.map((player) => player.address),
      room.betAmount,
    );
  }

  private async uncount(manager: EntityManager, addresses: string[], betAmount: string) {
    await manager.query(
      `UPDATE "users" SET "gamesPlayed" = GREATEST("gamesPlayed" - 1, 0), "wagered" = GREATEST("wagered" - $2, 0), "updatedAt" = now()
       WHERE "address" = ANY($1)`,
      [addresses, betAmount],
    );
  }
}
