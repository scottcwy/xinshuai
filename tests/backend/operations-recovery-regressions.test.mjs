import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { selectLatestCompleteBackup } from '../../scripts/restore-rehearsal.mjs';

const root = path.resolve(import.meta.dirname, '../..');

async function executable(filePath, content) {
  await writeFile(filePath, content, { mode: 0o700 });
  await chmod(filePath, 0o700);
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function backupEnvironment(directory, fakeBin, awsCli) {
  return {
    ...process.env,
    PATH: `${fakeBin}:${process.env.PATH}`,
    DATABASE_URL: 'postgres://backup-user@postgres:5432/app',
    BACKUP_BUCKET: 'backup-bucket',
    BACKUP_R2_ENDPOINT: 'https://r2.example',
    BACKUP_R2_ACCESS_KEY_ID: 'backup-access-key',
    BACKUP_R2_SECRET_ACCESS_KEY: 'backup-secret-key',
    BACKUP_DIR: directory,
    AWS_CLI_BIN: awsCli,
  };
}

test('backup publishes the completion marker after every backup sidecar', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-backup-'));
  const fakeBin = path.join(directory, 'bin');
  const awsLog = path.join(directory, 'aws.log');
  const awsCli = path.join(fakeBin, 'aws');
  await mkdir(fakeBin);
  await executable(
    path.join(fakeBin, 'pg_dump'),
    '#!/bin/sh\nfor arg in "$@"; do case "$arg" in --file=*) printf "dump" > "${arg#--file=}";; esac; done\n'
  );
  await executable(path.join(fakeBin, 'pg_restore'), '#!/bin/sh\nexit 0\n');
  await executable(
    awsCli,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "${awsLog}"\nexit 0\n`
  );

  const result = await run(
    process.execPath,
    ['scripts/backup-postgres.mjs'],
    backupEnvironment(directory, fakeBin, awsCli)
  );

  assert.equal(result.code, 0, `${result.stdout}\n${result.stderr}`);
  const uploads = (await readFile(awsLog, 'utf8'))
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.startsWith('s3 cp '));
  assert.equal(uploads.length, 4);
  assert.match(uploads[0], /postgres\/.*\.dump/);
  assert.match(uploads[1], /postgres\/.*\.dump\.sha256/);
  assert.match(uploads[2], /postgres\/.*\.dump\.json/);
  assert.match(uploads[3], /postgres\/.*\.dump\.complete/);
});

test('restore selection ignores the newest backup without a complete object set', () => {
  const complete = 'postgres/postgres-2026-07-28T00-00-00-000Z.dump';
  const incomplete = 'postgres/postgres-2026-07-29T00-00-00-000Z.dump';
  const objects = [
    complete,
    `${complete}.sha256`,
    `${complete}.json`,
    `${complete}.complete`,
    incomplete,
    `${incomplete}.sha256`,
    `${incomplete}.json`,
  ].map((Key, index) => ({
    Key,
    LastModified: new Date(Date.UTC(2026, 6, 28, 0, 0, index)).toISOString(),
  }));
  objects.find(({ Key }) => Key === incomplete).LastModified =
    '2026-07-29T00:00:00.000Z';

  assert.equal(selectLatestCompleteBackup(objects), complete);
  assert.throws(
    () =>
      selectLatestCompleteBackup(
        objects.filter(({ Key }) => !Key.startsWith(complete))
      ),
    /no complete postgres backup/
  );
});

const keyTables = [
  'user',
  'course',
  'course_version',
  'media_asset',
  'media_job',
  'assignment',
  'submission',
  'inquiry',
  'storage_capacity_snapshot',
];

function restoreEnvironment(directory, fakeBin, psqlLog, missingTable = '') {
  return {
    ...process.env,
    PATH: `${fakeBin}:${process.env.PATH}`,
    NODE_ENV: 'test',
    ALLOW_RESTORE_CHECK: 'true',
    BACKUP_FILE: path.join(directory, 'backup.dump'),
    RESTORE_DATABASE_URL: 'postgres://restore-user@postgres:5432/restore',
    PSQL_LOG: psqlLog,
    MISSING_TABLE: missingTable,
  };
}

test('restore check requires every key table and records exact counts', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-restore-'));
  const fakeBin = path.join(directory, 'bin');
  const psqlLog = path.join(directory, 'psql.log');
  await mkdir(fakeBin);
  await writeFile(path.join(directory, 'backup.dump'), 'dump\n');
  await executable(path.join(fakeBin, 'pg_restore'), '#!/bin/sh\nexit 0\n');
  await executable(
    path.join(fakeBin, 'psql'),
    `#!/bin/sh\ncommand_line="$*"\nprintf '%s\\n' "$command_line" >> "${psqlLog}"\ncase "$command_line" in\n  *"pg_catalog.pg_class"*)\n    for table in ${keyTables.join(' ')}; do\n      if [ "$table" != "\${MISSING_TABLE:-}" ]; then printf '%s\\n' "$table"; fi\n    done\n    ;;\n  *"count(*)"*)\n    case "$command_line" in\n      *'from "user"'*) printf '11\\n' ;;\n      *'from "course_version"'*) printf '13\\n' ;;\n      *'from "course"'*) printf '12\\n' ;;\n      *'from "media_asset"'*) printf '14\\n' ;;\n      *'from "media_job"'*) printf '15\\n' ;;\n      *'from "assignment"'*) printf '16\\n' ;;\n      *'from "submission"'*) printf '17\\n' ;;\n      *'from "inquiry"'*) printf '18\\n' ;;\n      *'from "storage_capacity_snapshot"'*) printf '19\\n' ;;\n      *) printf '0\\n' ;;\n    esac\n    ;;\n  *"select 1"*) printf '1\\n' ;;\nesac\n`
  );

  const result = await run(
    process.execPath,
    ['scripts/restore-check.mjs'],
    restoreEnvironment(directory, fakeBin, psqlLog)
  );

  assert.equal(result.code, 0, `${result.stdout}\n${result.stderr}`);
  const event = JSON.parse(result.stdout.trim());
  assert.deepEqual(event.keyTableStats, {
    user: 11,
    course: 12,
    course_version: 13,
    media_asset: 14,
    media_job: 15,
    assignment: 16,
    submission: 17,
    inquiry: 18,
    storage_capacity_snapshot: 19,
  });
  assert.match(await readFile(psqlLog, 'utf8'), /count\(\*\)/);
});

test('restore check fails before counting when a key table is missing', async () => {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), 'staraigc-restore-missing-')
  );
  const fakeBin = path.join(directory, 'bin');
  const psqlLog = path.join(directory, 'psql.log');
  await mkdir(fakeBin);
  await writeFile(path.join(directory, 'backup.dump'), 'dump\n');
  await executable(path.join(fakeBin, 'pg_restore'), '#!/bin/sh\nexit 0\n');
  await executable(
    path.join(fakeBin, 'psql'),
    `#!/bin/sh\ncommand_line="$*"\nprintf '%s\\n' "$command_line" >> "${psqlLog}"\ncase "$command_line" in\n  *"pg_catalog.pg_class"*)\n    for table in ${keyTables.join(' ')}; do\n      if [ "$table" != "assignment" ]; then printf '%s\\n' "$table"; fi\n    done\n    ;;\n  *"select 1"*) printf '1\\n' ;;\nesac\n`
  );

  const result = await run(
    process.execPath,
    ['scripts/restore-check.mjs'],
    restoreEnvironment(directory, fakeBin, psqlLog, 'assignment')
  );

  assert.notEqual(result.code, 0);
  assert.match(result.stdout, /postgres_restore_check_failed/);
  assert.match(result.stdout, /assignment/);
  assert.doesNotMatch(await readFile(psqlLog, 'utf8'), /count\(\*\)/);
});
