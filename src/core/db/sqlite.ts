import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';

import type { DbConfig } from './types';

const isCloudflareWorker =
  typeof globalThis !== 'undefined' && 'Cloudflare' in globalThis;

// SQLite/libsql singleton
let sqliteDbInstance: ReturnType<typeof drizzle> | null = null;

/**
 * The local libsql driver is a single asynchronous connection. Parallel HTTP
 * requests can interleave statements on it, which surfaces as SQLITE_BUSY /
 * "statements in progress" under the parallel e2e workers. Serialize DB
 * operations with a mutex: statements run one at a time, and an interactive
 * transaction holds the lock until commit/rollback. Remote (turso) and TCP
 * drivers are unaffected.
 */
type SqliteClient = ReturnType<typeof createClient>;
type SqliteTx = Awaited<ReturnType<SqliteClient['transaction']>>;

function serializeSqliteClient(client: SqliteClient): SqliteClient {
  let lock: Promise<void> = Promise.resolve();

  const acquire = async (): Promise<() => void> => {
    const previous = lock;
    let release: () => void = () => undefined;
    lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    return () => release();
  };

  const runWithLock =
    <Args extends unknown[], R>(fn: (...args: Args) => Promise<R>) =>
    async (...args: Args): Promise<R> => {
      const release = await acquire();
      try {
        return await fn.apply(client, args);
      } finally {
        release();
      }
    };

  const wrapTransaction = (tx: SqliteTx, release: () => void): SqliteTx =>
    new Proxy(tx, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop === 'commit' || prop === 'rollback') {
          return async (...args: unknown[]) => {
            try {
              return await value.apply(target, args);
            } finally {
              release();
            }
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });

  return new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (
        (prop === 'execute' || prop === 'batch' || prop === 'migrate') &&
        typeof value === 'function'
      ) {
        return runWithLock(value);
      }
      if (prop === 'transaction' && typeof value === 'function') {
        return async (...args: unknown[]) => {
          const release = await acquire();
          try {
            const tx = (await value.apply(target, args)) as SqliteTx;
            return wrapTransaction(tx, release);
          } catch (error) {
            release();
            throw error;
          }
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function createSqliteClient(
  databaseUrl: string,
  options: Record<string, string>
) {
  const client = createClient({
    url: databaseUrl,
    ...options,
  });
  if (databaseUrl.startsWith('file:')) {
    // Local SQLite: WAL + busy timeout keep concurrent processes from failing
    // with SQLITE_BUSY on a shared file DB.
    client.execute('PRAGMA journal_mode = WAL;').catch(() => undefined);
    client.execute('PRAGMA busy_timeout = 5000;').catch(() => undefined);
    client.execute('PRAGMA synchronous = NORMAL;').catch(() => undefined);
    return serializeSqliteClient(client);
  }
  return client;
}

export function createSqliteDb(config: DbConfig) {
  const databaseUrl = config.database_url;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set');
  }

  const options: Record<string, string> = {};
  if (config.database_auth_token) {
    options.authToken = config.database_auth_token;
  }

  // In Cloudflare Workers, create new connection each time
  if (isCloudflareWorker) {
    const client = createSqliteClient(databaseUrl, options);
    return drizzle({ client });
  }

  // Singleton mode: reuse existing instance
  if (config.db_singleton_enabled === 'true') {
    if (sqliteDbInstance) return sqliteDbInstance;

    const client = createSqliteClient(databaseUrl, options);
    sqliteDbInstance = drizzle({ client });
    return sqliteDbInstance;
  }

  // Non-singleton mode: create new connection each time
  const client = createSqliteClient(databaseUrl, options);
  return drizzle({ client });
}
