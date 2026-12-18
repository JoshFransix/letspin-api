import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChainService } from './chain/chain.service';
import { loadConfig, type AppConfig } from './config';
import { ENTITIES } from './database/entities';
import { dataSourceOptions } from './database/options';
import { GameController } from './game/game.controller';
import { GameService } from './game/game.service';
import { HouseService } from './house/house.service';
import { IndexerService } from './indexer/indexer.service';
import { LiveGateway } from './live/live.gateway';
import { StatusController } from './status.controller';
import { APP_CONFIG } from './tokens';

@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => loadConfig() }],
  exports: [APP_CONFIG],
})
class ConfigModule {}

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => dataSourceOptions(config.database),
    }),
    TypeOrmModule.forFeature(ENTITIES),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
  ],
  controllers: [GameController, StatusController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    ChainService,
    HouseService,
    GameService,
    IndexerService,
    LiveGateway,
  ],
})
export class AppModule {}
