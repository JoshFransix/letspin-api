import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

export enum RoomStatus {
  Waiting = 0,
  Running = 1,
  Done = 2,
  Refunded = 3,
}

const wei = { type: 'numeric', precision: 78, scale: 0 } as const;

@Entity('rooms')
export class RoomEntity {
  @PrimaryColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'smallint' })
  size!: number;

  @Column(wei)
  betAmount!: string;

  @Index()
  @Column({ type: 'smallint', default: RoomStatus.Waiting })
  status!: RoomStatus;

  @Column({ type: 'smallint', default: 0 })
  playerCount!: number;

  @Index()
  @Column({ type: 'varchar', length: 42, nullable: true })
  winner!: string | null;

  @Column({ ...wei, nullable: true })
  payout!: string | null;

  @Column({ ...wei, nullable: true })
  fee!: string | null;

  @Column({ ...wei, nullable: true })
  vrfRequestId!: string | null;

  @Column({ type: 'varchar', length: 66, nullable: true })
  vrfRequestTx!: string | null;

  @Column({ type: 'varchar', length: 66, nullable: true })
  completedTx!: string | null;

  @Column({ type: 'timestamptz' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  requestedAt!: Date | null;

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @OneToMany(() => PlayerEntity, (player) => player.room)
  players!: PlayerEntity[];
}

@Entity('players')
@Unique(['roomId', 'address'])
export class PlayerEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'bigint' })
  roomId!: string;

  @Index()
  @Column({ type: 'varchar', length: 42 })
  address!: string;

  @Column({ type: 'smallint' })
  character!: number;

  @Column({ type: 'varchar', length: 64 })
  nickname!: string;

  @Column({ type: 'smallint' })
  seat!: number;

  @Column({ type: 'boolean', default: false })
  isWinner!: boolean;

  @Column({ type: 'varchar', length: 66 })
  transactionHash!: string;

  @Column({ type: 'timestamptz' })
  joinedAt!: Date;

  @ManyToOne(() => RoomEntity, (room) => room.players, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'roomId' })
  room!: RoomEntity;
}

@Entity('users')
export class UserEntity {
  @PrimaryColumn({ type: 'varchar', length: 42 })
  address!: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  nickname!: string | null;

  @Column({ type: 'integer', default: 0 })
  gamesPlayed!: number;

  @Column({ type: 'integer', default: 0 })
  gamesWon!: number;

  @Column({ ...wei, default: '0' })
  wagered!: string;

  @Index()
  @Column({ ...wei, default: '0' })
  winnings!: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastPlayedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('indexer_state')
export class IndexerStateEntity {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  key!: string;

  @Column({ type: 'text' })
  value!: string;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

export const ENTITIES = [RoomEntity, PlayerEntity, UserEntity, IndexerStateEntity];
