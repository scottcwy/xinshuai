import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);

function requiredEnv(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function logEvent(event, fields = {}) {
  console.log(JSON.stringify({ event, ...fields }));
}

function redactErrorMessage(error, secrets) {
  let message = error instanceof Error ? error.message : 'restore check failed';
  for (const secret of secrets) {
    if (secret) message = message.replaceAll(secret, '[REDACTED]');
  }
  return message.replaceAll(
    /postgres(?:ql)?:\/\/[^\s'"`]+/gi,
    'postgres://[REDACTED]'
  );
}

const KEY_TABLES = Object.freeze([
  'user',
  'course',
  'course_version',
  'media_asset',
  'media_job',
  'assignment',
  'submission',
  'inquiry',
  'storage_capacity_snapshot',
]);

const KEY_TABLE_NAMES_SQL = KEY_TABLES.map((table) => `'${table}'`).join(', ');

const KEY_TABLE_EXISTENCE_QUERY = `
  SELECT c.relname
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relname IN (${KEY_TABLE_NAMES_SQL})
  ORDER BY c.relname
`;

function quoteKeyTableIdentifier(table) {
  if (!KEY_TABLES.includes(table)) {
    throw new Error(`unsupported restore key table: ${table}`);
  }
  return `"${table.replaceAll('"', '""')}"`;
}

function parseExactCount(stdout, table) {
  const value = stdout.trim();
  if (!/^\d+$/.test(value)) {
    throw new Error(`restore count for ${table} was not an integer`);
  }
  const count = Number(value);
  return Number.isSafeInteger(count) ? count : value;
}

async function collectKeyTableStats(restoreDatabaseUrl) {
  await execFile('psql', [
    `--dbname=${restoreDatabaseUrl}`,
    '--command=ANALYZE',
  ]);
  const { stdout } = await execFile('psql', [
    `--dbname=${restoreDatabaseUrl}`,
    '--no-align',
    '--tuples-only',
    `--command=${KEY_TABLE_EXISTENCE_QUERY}`,
  ]);
  const existingTables = new Set(
    stdout
      .split(/\r?\n/)
      .map((table) => table.trim())
      .filter(Boolean)
  );
  const missingTables = KEY_TABLES.filter(
    (table) => !existingTables.has(table)
  );
  if (missingTables.length > 0) {
    throw new Error(
      `restore is missing key tables: ${missingTables.join(', ')}`
    );
  }

  const keyTableStats = {};
  for (const table of KEY_TABLES) {
    const countResult = await execFile('psql', [
      `--dbname=${restoreDatabaseUrl}`,
      '--no-align',
      '--tuples-only',
      `--command=select count(*)::text from ${quoteKeyTableIdentifier(table)}`,
    ]);
    keyTableStats[table] = parseExactCount(countResult.stdout, table);
  }
  return keyTableStats;
}

export async function runRestoreCheck(env = process.env) {
  if (env.NODE_ENV === 'production' || env.ALLOW_RESTORE_CHECK !== 'true') {
    throw new Error(
      'restore rehearsal requires a temporary database and ALLOW_RESTORE_CHECK=true'
    );
  }
  const backupFile = requiredEnv(env, 'BACKUP_FILE');
  const restoreDatabaseUrl = requiredEnv(env, 'RESTORE_DATABASE_URL');

  try {
    await execFile('pg_restore', ['--list', backupFile]);
    await execFile('pg_restore', [
      '--exit-on-error',
      '--clean',
      '--if-exists',
      '--no-owner',
      `--dbname=${restoreDatabaseUrl}`,
      backupFile,
    ]);
    await execFile('psql', [
      `--dbname=${restoreDatabaseUrl}`,
      '--no-align',
      '--tuples-only',
      '--command=select 1',
    ]);
    const keyTableStats = await collectKeyTableStats(restoreDatabaseUrl);
    logEvent('postgres_restore_check_succeeded', {
      backupFile,
      keyTableStats,
    });
    return { keyTableStats };
  } catch (error) {
    logEvent('postgres_restore_check_failed', {
      backupFile,
      message: redactErrorMessage(error, [restoreDatabaseUrl]),
    });
    throw error;
  }
}

if (process.argv[1]?.endsWith('/restore-check.mjs')) {
  runRestoreCheck().catch(() => {
    process.exitCode = 1;
  });
}
