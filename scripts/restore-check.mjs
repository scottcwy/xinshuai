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
    logEvent('postgres_restore_check_succeeded', { backupFile });
    return true;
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
