import type { DataSourceOptions } from 'typeorm';
import type { AppConfig } from '../config';
import { ENTITIES } from './entities';
import { InitialSchema1797552000000 } from './migrations/1797552000000-initial-schema';
import { DrawRetries1797638400000 } from './migrations/1797638400000-draw-retries';

export function dataSourceOptions(config: AppConfig['database']): DataSourceOptions {
  return {
    type: 'postgres',
    host: config.host,
    port: config.port,
    username: config.username,
    password: config.password,
    database: config.name,
    entities: ENTITIES,
    migrations: [InitialSchema1797552000000, DrawRetries1797638400000],
    migrationsRun: true,
    synchronize: false,
  };
}
