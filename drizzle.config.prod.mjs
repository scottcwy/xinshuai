/**
 * Migration config for the operational tools image.
 *
 * Deliberately free of repository imports so that image can run migrations
 * without the TypeScript source tree: `drizzle-kit migrate` only needs the
 * journal and SQL under ./drizzle plus DATABASE_URL from the runtime env.
 *
 * The development config (drizzle.config.ts) is unchanged and still loads
 * .env files via src/lib/env for local and CI use.
 */
import { defineConfig } from 'drizzle-kit';

const provider = process.env.DATABASE_PROVIDER || 'postgres';

const dialectMap = {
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

export default defineConfig({
  out: './drizzle',
  dialect,
  dbCredentials:
    dialect === 'turso'
      ? { url: databaseUrl, authToken: process.env.DATABASE_AUTH_TOKEN }
      : { url: databaseUrl },
});
