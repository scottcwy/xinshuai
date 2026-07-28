import { envConfigs } from '@/config';

import { closeDb as closeDbConnection, createDb } from './create-db';

// workerd forbids reusing TCP sockets across requests ("Cannot perform I/O on
// behalf of a different request"), so TCP-backed drivers (postgres/mysql) must
// get a fresh client per call there — Hyperdrive does the real pooling at the
// edge. The D1 binding and local Node drivers are safe to cache.
const isCloudflareWorker =
  (typeof navigator !== 'undefined' &&
    navigator.userAgent === 'Cloudflare-Workers') ||
  (typeof globalThis !== 'undefined' && 'Cloudflare' in globalThis);

const TCP_PROVIDERS = ['postgresql', 'postgres', 'mysql'];

let dbInstance: any = null;

function dbConfig() {
  return {
    database_provider: envConfigs.database_provider,
    database_url: envConfigs.database_url || 'file:data/local.db',
    database_auth_token: envConfigs.database_auth_token || undefined,
    db_schema: envConfigs.db_schema,
    db_singleton_enabled: envConfigs.db_singleton_enabled,
    db_max_connections: envConfigs.db_max_connections,
  };
}

export function db() {
  if (dbInstance) return dbInstance;

  const instance = createDb(dbConfig());

  if (
    !isCloudflareWorker ||
    !TCP_PROVIDERS.includes(envConfigs.database_provider)
  ) {
    dbInstance = instance;
  }

  return instance;
}

export async function closeDb() {
  await closeDbConnection(dbConfig());
  dbInstance = null;
}

export type { DbConfig } from './types';
export { createDb } from './create-db';
