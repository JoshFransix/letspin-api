export interface AppConfig {
  port: number;
  corsOrigins: string[];
  database: {
    host: string;
    port: number;
    username: string;
    password: string;
    name: string;
  };
  chain: {
    rpcUrl: string;
    contractAddress: string;
    deploymentBlock: number;
  };
  indexer: {
    enabled: boolean;
    pollIntervalMs: number;
    batchSize: number;
    confirmations: number;
  };
  house: {
    enabled: boolean;
    mnemonic?: string;
    walletCount: number;
    fillAfterSeconds: number;
  };
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is required`);
  return value;
}

function integer(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${key} must be a non-negative integer`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const contractAddress = required(env, 'CONTRACT_ADDRESS');
  if (!/^0x[0-9a-fA-F]{40}$/.test(contractAddress)) throw new Error('CONTRACT_ADDRESS is not a valid address');

  const houseEnabled = env.HOUSE_ENABLED === 'true';

  return {
    port: integer(env, 'PORT', 3002),
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:5173')
      .split(',')
      .map((origin) => origin.trim().replace(/\/$/, ''))
      .filter(Boolean),
    database: {
      host: env.DB_HOST ?? 'localhost',
      port: integer(env, 'DB_PORT', 5432),
      username: env.DB_USERNAME ?? 'letspin',
      password: required(env, 'DB_PASSWORD'),
      name: env.DB_NAME ?? 'letspin',
    },
    chain: {
      rpcUrl: required(env, 'RPC_URL'),
      contractAddress,
      deploymentBlock: integer(env, 'CONTRACT_DEPLOYMENT_BLOCK', 0),
    },
    indexer: {
      enabled: env.INDEXER_ENABLED !== 'false',
      pollIntervalMs: integer(env, 'INDEXER_POLL_INTERVAL_MS', 15000),
      batchSize: integer(env, 'INDEXER_BATCH_SIZE', 5000),
      confirmations: integer(env, 'INDEXER_CONFIRMATIONS', 1),
    },
    house: {
      enabled: houseEnabled,
      mnemonic: houseEnabled ? required(env, 'HOUSE_MNEMONIC') : undefined,
      walletCount: integer(env, 'HOUSE_WALLET_COUNT', 9),
      fillAfterSeconds: integer(env, 'HOUSE_FILL_AFTER_SECONDS', 20),
    },
  };
}
