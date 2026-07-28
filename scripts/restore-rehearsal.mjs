import { execFile as execFileCallback } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, unlink } from 'node:fs/promises';
import { basename } from 'node:path';
import { promisify } from 'node:util';

import { buildS3ApiArgs } from './r2-cli.mjs';
import { runRestoreCheck } from './restore-check.mjs';

const execFile = promisify(execFileCallback);

function required(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function awsEnvironment(env) {
  return {
    ...env,
    AWS_ACCESS_KEY_ID: required(env, 'BACKUP_R2_ACCESS_KEY_ID'),
    AWS_SECRET_ACCESS_KEY: required(env, 'BACKUP_R2_SECRET_ACCESS_KEY'),
    AWS_DEFAULT_REGION: 'auto',
    AWS_EC2_METADATA_DISABLED: 'true',
  };
}

async function runAws(args, env) {
  return execFile(env.AWS_CLI_BIN?.trim() || 'aws', args, {
    env: awsEnvironment(env),
    maxBuffer: 10 * 1024 * 1024,
  });
}

const BACKUP_SIDECARS = ['.sha256', '.json', '.complete'];

export function selectLatestCompleteBackup(objects) {
  const objectsByKey = new Map(
    objects
      .filter((object) => typeof object?.Key === 'string')
      .map((object) => [object.Key, object])
  );
  const candidates = [...objectsByKey.values()].filter((object) => {
    if (!object.Key.endsWith('.dump')) return false;
    return BACKUP_SIDECARS.every((suffix) =>
      objectsByKey.has(`${object.Key}${suffix}`)
    );
  });
  candidates.sort((left, right) =>
    String(right.LastModified || '').localeCompare(
      String(left.LastModified || '')
    )
  );
  if (!candidates[0]?.Key) {
    throw new Error('backup bucket contains no complete postgres backup');
  }
  return candidates[0].Key;
}

async function latestBackupKey(env) {
  const bucket = required(env, 'BACKUP_BUCKET');
  const endpoint = required(env, 'BACKUP_R2_ENDPOINT');
  let continuationToken;
  const objects = [];
  do {
    const args = buildS3ApiArgs('list-objects-v2', {
      bucket,
      prefix: 'postgres/',
      endpoint,
      continuationToken,
    });
    const { stdout } = await runAws(args, env);
    const page = JSON.parse(stdout || '{}');
    objects.push(...(page.Contents || []));
    continuationToken = page.IsTruncated
      ? page.NextContinuationToken
      : undefined;
  } while (continuationToken);
  return { bucket, endpoint, key: selectLatestCompleteBackup(objects) };
}

async function sha256File(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

export function parseChecksumSidecar(text, expectedFilename) {
  const match = text.trim().match(/^([0-9a-f]{64})\s+\*?([^\s]+)$/i);
  if (!match || basename(match[2]) !== expectedFilename) {
    throw new Error(`checksum sidecar does not match ${expectedFilename}`);
  }
  return match[1].toLowerCase();
}

export async function runRestoreRehearsal(env = process.env) {
  if (env.NODE_ENV === 'production' || env.ALLOW_RESTORE_CHECK !== 'true') {
    throw new Error(
      'restore rehearsal requires a non-production environment and ALLOW_RESTORE_CHECK=true'
    );
  }
  const startedAt = new Date();
  const backupDir = env.BACKUP_DIR?.trim() || '/var/lib/staraigc/backups';
  await mkdir(backupDir, { recursive: true });
  const backup = await latestBackupKey(env);
  const backupFile = `${backupDir}/restore-latest.dump`;
  const checksumFile = `${backupFile}.sha256`;
  const metadataFile = `${backupFile}.json`;
  const copyObject = async (key, destination) =>
    runAws(
      [
        's3',
        'cp',
        `s3://${backup.bucket}/${key}`,
        destination,
        '--endpoint-url',
        backup.endpoint,
        '--only-show-errors',
      ],
      env
    );

  try {
    await copyObject(backup.key, backupFile);
    await copyObject(`${backup.key}.sha256`, checksumFile);
    await copyObject(`${backup.key}.json`, metadataFile);

    const fileStat = await stat(backupFile);
    const checksum = await sha256File(backupFile);
    const expectedChecksum = parseChecksumSidecar(
      await readFile(checksumFile, 'utf8'),
      basename(backup.key)
    );
    if (checksum !== expectedChecksum) {
      throw new Error('downloaded backup checksum does not match sidecar');
    }
    const metadata = JSON.parse(await readFile(metadataFile, 'utf8'));
    if (
      metadata.objectKey !== backup.key ||
      metadata.sha256 !== expectedChecksum ||
      metadata.bytes !== fileStat.size
    ) {
      throw new Error('backup metadata does not match downloaded backup');
    }

    const restoreResult = await runRestoreCheck({
      ...env,
      BACKUP_FILE: backupFile,
    });
    const completedAt = new Date();
    const result = {
      event: 'postgres_restore_rehearsal_succeeded',
      objectKey: backup.key,
      sha256: checksum,
      bytes: fileStat.size,
      schemaVersion: metadata.schemaVersion || 'unknown',
      keyTableStats: restoreResult.keyTableStats,
      checksumVerified: true,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      rtoMs: completedAt.getTime() - startedAt.getTime(),
    };
    console.log(JSON.stringify(result));
    return result;
  } finally {
    await Promise.all(
      [backupFile, checksumFile, metadataFile].map((filePath) =>
        unlink(filePath).catch(() => undefined)
      )
    );
  }
}

if (process.argv[1]?.endsWith('/restore-rehearsal.mjs')) {
  runRestoreRehearsal().catch((error) => {
    console.error(
      error instanceof Error ? error.message : 'restore rehearsal failed'
    );
    process.exitCode = 1;
  });
}
