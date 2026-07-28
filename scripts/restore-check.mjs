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

const KEY_TABLE_STATS_QUERY = `
  SELECT coalesce(
    json_object_agg(relname, n_live_tup ORDER BY relname),
    '{}'::json
  )::text
  FROM pg_stat_user_tables
  WHERE schemaname = 'public'
    AND relname IN (
      'user', 'course', 'course_version', 'media_asset', 'media_job',
      'assignment', 'submission', 'inquiry', 'storage_capacity_snapshot'
    )
`;

async function collectKeyTableStats(restoreDatabaseUrl) {
  await execFile('psql', [
    `--dbname=${restoreDatabaseUrl}`,
    '--command=ANALYZE',
  ]);
  const { stdout } = await execFile('psql', [
    `--dbname=${restoreDatabaseUrl}`,
    '--no-align',
    '--tuples-only',
    `--command=${KEY_TABLE_STATS_QUERY}`,
  ]);
  try {
    return JSON.parse(stdout.trim() || '{}');
  } catch {
    throw new Error('restore key table statistics were not valid JSON');
  }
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
