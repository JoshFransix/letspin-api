import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1797552000000 implements MigrationInterface {
  name = 'InitialSchema1797552000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "rooms" (
        "id" bigint PRIMARY KEY,
        "size" smallint NOT NULL,
        "betAmount" numeric(78, 0) NOT NULL,
        "status" smallint NOT NULL DEFAULT 0,
        "playerCount" smallint NOT NULL DEFAULT 0,
        "winner" varchar(42),
        "payout" numeric(78, 0),
        "fee" numeric(78, 0),
        "vrfRequestId" numeric(78, 0),
        "vrfRequestTx" varchar(66),
        "completedTx" varchar(66),
        "createdAt" timestamptz NOT NULL,
        "startedAt" timestamptz,
        "completedAt" timestamptz
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_rooms_status" ON "rooms" ("status")`);
    await queryRunner.query(`CREATE INDEX "IDX_rooms_winner" ON "rooms" ("winner")`);
    await queryRunner.query(`CREATE INDEX "IDX_rooms_completedAt" ON "rooms" ("completedAt")`);

    await queryRunner.query(`
      CREATE TABLE "players" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "roomId" bigint NOT NULL REFERENCES "rooms" ("id") ON DELETE CASCADE,
        "address" varchar(42) NOT NULL,
        "character" smallint NOT NULL,
        "nickname" varchar(64) NOT NULL,
        "seat" smallint NOT NULL,
        "isWinner" boolean NOT NULL DEFAULT false,
        "transactionHash" varchar(66) NOT NULL,
        "joinedAt" timestamptz NOT NULL,
        CONSTRAINT "UQ_players_room_address" UNIQUE ("roomId", "address")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_players_address" ON "players" ("address")`);

    await queryRunner.query(`
      CREATE TABLE "users" (
        "address" varchar(42) PRIMARY KEY,
        "nickname" varchar(64),
        "gamesPlayed" integer NOT NULL DEFAULT 0,
        "gamesWon" integer NOT NULL DEFAULT 0,
        "wagered" numeric(78, 0) NOT NULL DEFAULT 0,
        "winnings" numeric(78, 0) NOT NULL DEFAULT 0,
        "lastPlayedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_users_winnings" ON "users" ("winnings")`);

    await queryRunner.query(`
      CREATE TABLE "indexer_state" (
        "key" varchar(64) PRIMARY KEY,
        "value" text NOT NULL,
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "indexer_state"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TABLE "players"`);
    await queryRunner.query(`DROP TABLE "rooms"`);
  }
}
