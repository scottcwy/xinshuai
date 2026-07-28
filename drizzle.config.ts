import { defineConfig } from 'drizzle-kit';

import { loadEnvFiles } from './src/lib/env';

loadEnvFiles();

const provider = process.env.DATABASE_PROVIDER || 'postgres';

const dialectMap: Record<string, 'sqlite' | 'postgresql' | 'mysql' | 'turso'> =
  {
    sqlite: 'sqlite',
    postgres: 'postgresql',
    postgresql: 'postgresql',
    mysql: 'mysql',
    turso: 'turso',
    d1: 'sqlite',
  };

const dialect = dialectMap[provider];
if (!dialect) {
  throw new Error(
    `Unsupported database provider: ${provider} (supported: ${Object.keys(dialectMap).join(', ')})`
  );
}
const databaseUrl =
  process.env.DATABASE_URL ||
  (['sqlite', 'd1'].includes(provider) ? 'file:data/local.db' : '');

// Turso is a remote libsql database: it needs an auth token in addition to the
// libsql:// URL. Other dialects (sqlite/postgres/mysql) use the URL alone.
const dbCredentials =
  dialect === 'turso'
    ? {
        url: databaseUrl,
        authToken: process.env.DATABASE_AUTH_TOKEN,
      }
    : {
        url: databaseUrl,
      };

export default defineConfig({
  schema: './src/config/db/schema.ts',
  out: './drizzle',
  dialect,
  dbCredentials,
});
