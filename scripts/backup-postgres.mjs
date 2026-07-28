import { execFile as execFileCallback } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';

import { buildS3ApiArgs } from './r2-cli.mjs';

const execFile = promisify(execFileCallback);

const DEFAULT_BACKUP_DIR = './backups';
const DEFAULT_LOCAL_RETENTION = 3;

function requiredEnv(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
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
    files
      .slice(retention)
      .flatMap((file) =>
        [
          file.filePath,
          `${file.filePath}.sha256`,
          `${file.filePath}.json`,
          `${file.filePath}.complete`,
        ].map(async (path) => unlink(path).catch(() => undefined))
      )
  );
}

async function sha256File(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

function awsEnvironment(env, accessKeyId, secretAccessKey) {
  return {
    ...env,
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_DEFAULT_REGION: 'auto',
    AWS_EC2_METADATA_DISABLED: 'true',
  };
}

export async function runBackup(env = process.env) {
  const databaseUrl = requiredEnv(env, 'DATABASE_URL');
  const backupBucket = requiredEnv(env, 'BACKUP_BUCKET');
  const r2Endpoint = requiredEnv(env, 'BACKUP_R2_ENDPOINT');
  const accessKeyId = requiredEnv(env, 'BACKUP_R2_ACCESS_KEY_ID');
  const secretAccessKey = requiredEnv(env, 'BACKUP_R2_SECRET_ACCESS_KEY');
  const backupDir = env.BACKUP_DIR?.trim() || DEFAULT_BACKUP_DIR;
  const schemaVersion = env.BACKUP_SCHEMA_VERSION?.trim() || 'unknown';
  const retention = Number(
    env.BACKUP_LOCAL_RETENTION || DEFAULT_LOCAL_RETENTION
  );
  if (!Number.isInteger(retention) || retention < 1) {
    throw new Error('BACKUP_LOCAL_RETENTION must be a positive integer');
  }

  await mkdir(backupDir, { recursive: true });
  const filename = `postgres-${backupTimestamp()}.dump`;
  const filePath = `${backupDir}/${filename}`;
  const objectKey = `postgres/${filename}`;
  const checksumPath = `${filePath}.sha256`;
  const metadataPath = `${filePath}.json`;
  const completePath = `${filePath}.complete`;

  try {
    await execFile('pg_dump', [
      `--dbname=${databaseUrl}`,
      '--format=custom',
      '--no-owner',
      `--file=${filePath}`,
    ]);
    await execFile('pg_restore', ['--list', filePath]);
    const fileStat = await stat(filePath);
    const checksum = await sha256File(filePath);
    const metadata = {
      schemaVersion,
      objectKey,
      bytes: fileStat.size,
      sha256: checksum,
      createdAt: new Date().toISOString(),
    };
    await writeFile(checksumPath, `${checksum}  ${filename}\n`, {
      mode: 0o600,
    });
    await writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, {
      mode: 0o600,
    });
    await writeFile(
      completePath,
      `${JSON.stringify(
        {
          objectKey,
          sha256: checksum,
          bytes: fileStat.size,
          completedAt: new Date().toISOString(),
        },
        null,
        2
      )}\n`,
      { mode: 0o600 }
    );

    const aws = env.AWS_CLI_BIN?.trim() || 'aws';
    const awsEnv = awsEnvironment(env, accessKeyId, secretAccessKey);
    const upload = async (path, key, contentType) =>
      execFile(
        aws,
        [
          's3',
          'cp',
          path,
          `s3://${backupBucket}/${key}`,
          '--endpoint-url',
          r2Endpoint,
          '--only-show-errors',
          '--content-type',
          contentType,
        ],
        { env: awsEnv }
      );
    await upload(filePath, objectKey, 'application/octet-stream');
    await upload(`${filePath}.sha256`, `${objectKey}.sha256`, 'text/plain');
    await upload(`${filePath}.json`, `${objectKey}.json`, 'application/json');
    await upload(completePath, `${objectKey}.complete`, 'application/json');
    await execFile(
      aws,
      buildS3ApiArgs('head-object', {
        bucket: backupBucket,
        key: `${objectKey}.complete`,
        endpoint: r2Endpoint,
      }),
      { env: awsEnv }
    );
    await pruneLocalBackups(backupDir, retention);
    logEvent('postgres_backup_succeeded', {
      file: filename,
      objectKey,
      bucket: backupBucket,
      bytes: fileStat.size,
      sha256: checksum,
      schemaVersion,
    });
    return {
      filePath,
      objectKey,
      bucket: backupBucket,
      bytes: fileStat.size,
      sha256: checksum,
      schemaVersion,
    };
  } catch (error) {
    logEvent('postgres_backup_failed', {
      file: filename,
      message: redactErrorMessage(error, [
        databaseUrl,
        r2Endpoint,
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
