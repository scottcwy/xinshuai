import { execFile as execFileCallback } from 'node:child_process';
import {
  chmod,
  mkdir,
  readdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);

const DEFAULT_BACKUP_DIR = './backups';
const DEFAULT_LOCAL_RETENTION = 3;

function requiredEnv(env, name, ...aliases) {
  for (const candidate of [name, ...aliases]) {
    const value = env[candidate]?.trim();
    if (value) return value;
  }
  throw new Error(`${name} is required`);
}

function backupTimestamp(date = new Date()) {
  return date.toISOString().replaceAll(/[:.]/g, '-');
}

function logEvent(event, fields = {}) {
  console.log(JSON.stringify({ event, ...fields }));
}

function redactErrorMessage(error, secrets) {
  let message = error instanceof Error ? error.message : 'backup failed';
  for (const secret of secrets) {
    if (secret) message = message.replaceAll(secret, '[REDACTED]');
  }
  return message.replaceAll(
    /postgres(?:ql)?:\/\/[^\s'"`]+/gi,
    'postgres://[REDACTED]'
  );
}

export async function writeAwsCliConfig({ backupDir, endpoint, region }) {
  if (!new URL(endpoint).hostname.endsWith('.myqcloud.com')) return undefined;

  const configPath = path.join(backupDir, '.aws-cos-config');
  await writeFile(
    configPath,
    `[default]\nregion = ${region}\ns3 =\n    addressing_style = virtual\n`,
    { mode: 0o600 }
  );
  await chmod(configPath, 0o600);
  return configPath;
}

async function pruneLocalBackups(directory, retention) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^postgres-[0-9TZ_.-]+\.dump$/.test(entry.name)) {
      continue;
    }
    const filePath = `${directory}/${entry.name}`;
    const fileStat = await stat(filePath);
    files.push({ filePath, mtimeMs: fileStat.mtimeMs });
  }
  files.sort((left, right) => right.mtimeMs - left.mtimeMs);
  await Promise.all(
    files.slice(retention).map((file) => unlink(file.filePath))
  );
}

export async function runBackup(env = process.env) {
  const databaseUrl = requiredEnv(env, 'DATABASE_URL');
  const backupBucket = requiredEnv(env, 'R2_BACKUP_BUCKET', 'BACKUP_BUCKET');
  const backupEndpoint = requiredEnv(
    env,
    'R2_BACKUP_ENDPOINT',
    'BACKUP_R2_ENDPOINT'
  );
  const accessKeyId = requiredEnv(
    env,
    'R2_BACKUP_ACCESS_KEY',
    'BACKUP_R2_ACCESS_KEY_ID'
  );
  const secretAccessKey = requiredEnv(
    env,
    'R2_BACKUP_SECRET_KEY',
    'BACKUP_R2_SECRET_ACCESS_KEY'
  );
  const region =
    env.R2_BACKUP_REGION?.trim() || env.BACKUP_REGION?.trim() || 'auto';
  const backupDir = env.BACKUP_DIR?.trim() || DEFAULT_BACKUP_DIR;
  const retention = Number(
    env.BACKUP_LOCAL_RETENTION || DEFAULT_LOCAL_RETENTION
  );
  if (!Number.isInteger(retention) || retention < 1) {
    throw new Error('BACKUP_LOCAL_RETENTION must be a positive integer');
  }

  await mkdir(backupDir, { recursive: true });
  const awsConfigPath = await writeAwsCliConfig({
    backupDir,
    endpoint: backupEndpoint,
    region,
  });
  const filename = `postgres-${backupTimestamp()}.dump`;
  const filePath = `${backupDir}/${filename}`;
  const objectKey = `postgres/${filename}`;

  try {
    await execFile('pg_dump', [
      `--dbname=${databaseUrl}`,
      '--format=custom',
      '--no-owner',
      `--file=${filePath}`,
    ]);
    await execFile('pg_restore', ['--list', filePath]);

    await execFile(
      env.AWS_CLI_BIN?.trim() || 'aws',
      [
        's3',
        'cp',
        filePath,
        `s3://${backupBucket}/${objectKey}`,
        '--endpoint-url',
        backupEndpoint,
        '--only-show-errors',
      ],
      {
        env: {
          ...env,
          AWS_ACCESS_KEY_ID: accessKeyId,
          AWS_SECRET_ACCESS_KEY: secretAccessKey,
          AWS_DEFAULT_REGION: region,
          AWS_EC2_METADATA_DISABLED: 'true',
          ...(awsConfigPath ? { AWS_CONFIG_FILE: awsConfigPath } : {}),
        },
      }
    );
    await pruneLocalBackups(backupDir, retention);
    logEvent('postgres_backup_succeeded', {
      file: filename,
      objectKey,
      bucket: backupBucket,
    });
    return { filePath, objectKey, bucket: backupBucket };
  } catch (error) {
    logEvent('postgres_backup_failed', {
      file: filename,
      message: redactErrorMessage(error, [
        databaseUrl,
        backupEndpoint,
        accessKeyId,
        secretAccessKey,
      ]),
    });
    throw error;
  }
}

if (process.argv[1]?.endsWith('/backup-postgres.mjs')) {
  runBackup().catch(() => {
    process.exitCode = 1;
  });
}
