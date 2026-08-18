// Resets the dedicated PostgreSQL e2e database (default: xinshu_e2e).
// Runs first in the Playwright webServer command so each e2e run starts from a
// clean schema. The admin connection goes through the same host/user/password
// as E2E_DATABASE_URL but targets the `postgres` maintenance database.
import postgres from 'postgres';

const databaseUrl = process.env.E2E_DATABASE_URL || process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('E2E_DATABASE_URL or DATABASE_URL is required');
}

const target = new URL(databaseUrl);
const databaseName = decodeURIComponent(target.pathname.slice(1));
if (!databaseName || databaseName === 'postgres') {
  throw new Error(
    `Refusing to reset maintenance database: ${databaseName || '(empty)'}`
  );
}

target.pathname = '/postgres';
const admin = postgres(target.toString(), {
  max: 1,
  onnotice: () => {}, // 忽略 collation version 警告
});

const identifier = `"${databaseName.replace(/"/g, '""')}"`;
await admin.unsafe(`DROP DATABASE IF EXISTS ${identifier} WITH (FORCE)`);
await admin.unsafe(`CREATE DATABASE ${identifier} TEMPLATE template0`);
await admin.end();
console.log(`playwright postgres db ready: ${databaseName}`);
