import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DrawRetries1797638400000 implements MigrationInterface {
  name = 'DrawRetries1797638400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "rooms" ADD COLUMN "requestedAt" timestamptz`);
    await queryRunner.query(`UPDATE "rooms" SET "requestedAt" = "startedAt"`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "rooms" DROP COLUMN "requestedAt"`);
  }
}
