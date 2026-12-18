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

const toDate = (seconds: bigint) => new Date(Number(seconds) * 1000);

export interface IndexerProgress {
  lastIndexedBlock: number | null;
  chainHead: number | null;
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

    const touched = new Set<string>();
    await this.dataSource.transaction(async (manager) => {
      for (const log of logs) {
        const event = this.chain.iface.parseLog(log);
        if (!event) continue;
        const roomId = await this.apply(manager, event, log);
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

  // Every handler is safe to replay: a crash between commits re-runs the same block range.
  private async apply(manager: EntityManager, event: LogDescription, log: Log): Promise<string | undefined> {
    const args = event.args;
    const roomId = event.name === 'NicknameSet' ? undefined : String(args.roomId);

    switch (event.name) {
      case 'RoomCreated':
        await manager
          .createQueryBuilder()
          .insert()
          .into(RoomEntity)
          .values({
            id: roomId,
            size: Number(args.roomSize),
            betAmount: args.betAmount.toString(),
            status: RoomStatus.Waiting,
            createdAt: toDate(args.timestamp),
          })
          .orIgnore()
          .execute();
        break;

      case 'PlayerJoined':
        await this.playerJoined(manager, roomId!, event, log);
        break;

      case 'GameStarted':
        await manager.update(RoomEntity, { id: roomId }, { status: RoomStatus.Running, startedAt: toDate(args.timestamp) });
        break;

      case 'RandomnessRequested':
        await manager.update(RoomEntity, { id: roomId }, { vrfRequestId: args.requestId.toString(), vrfRequestTx: log.transactionHash });
        break;

      case 'GameCompleted':
        await this.gameCompleted(manager, roomId!, event, log);
        break;

      case 'NicknameSet':
        await manager.upsert(UserEntity, { address: args.player.toLowerCase(), nickname: args.nickname }, ['address']);
        break;
    }
    return roomId;
  }

  private async playerJoined(manager: EntityManager, roomId: string, event: LogDescription, log: Log) {
    const { args } = event;
    const address = args.player.toLowerCase();
    const room = await manager.findOneByOrFail(RoomEntity, { id: roomId });

    const inserted = await manager
      .createQueryBuilder()
      .insert()
      .into(PlayerEntity)
      .values({
        roomId,
        address,
        character: Number(args.character),
        nickname: args.nickname,
        seat: Number(args.currentPlayers) - 1,
        transactionHash: log.transactionHash,
        joinedAt: toDate(args.timestamp),
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    if (inserted.raw.length === 0) return;

    await manager.update(RoomEntity, { id: roomId }, { playerCount: Number(args.currentPlayers) });
    await manager.query(
      `INSERT INTO "users" ("address", "nickname", "gamesPlayed", "wagered", "lastPlayedAt")
       VALUES ($1, $2, 1, $3, $4)
       ON CONFLICT ("address") DO UPDATE SET
         "gamesPlayed" = "users"."gamesPlayed" + 1,
         "wagered" = "users"."wagered" + EXCLUDED."wagered",
         "lastPlayedAt" = EXCLUDED."lastPlayedAt",
         "updatedAt" = now()`,
      [address, args.nickname, room.betAmount, toDate(args.timestamp)],
    );
  }

  private async gameCompleted(manager: EntityManager, roomId: string, event: LogDescription, log: Log) {
    const { args } = event;
    const winner = args.winner.toLowerCase();

    const settled = await manager.update(
      RoomEntity,
      { id: roomId, status: RoomStatus.Running },
      {
        status: RoomStatus.Done,
        winner,
        payout: args.payout.toString(),
        fee: args.feeAmount.toString(),
        completedTx: log.transactionHash,
        completedAt: toDate(args.timestamp),
      },
    );
    if (!settled.affected) return;

    await manager.update(PlayerEntity, { roomId, address: winner }, { isWinner: true });
    await manager.query(
      `UPDATE "users" SET "gamesWon" = "gamesWon" + 1, "winnings" = "winnings" + $2, "updatedAt" = now() WHERE "address" = $1`,
      [winner, args.payout.toString()],
    );
  }
}
