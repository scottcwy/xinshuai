import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

async function exists(relativePath) {
  await fs.access(path.join(root, relativePath));
}

test('backup, restore rehearsal, and CI quality gate are explicit backend artifacts', async () => {
  await exists('scripts/backup-postgres.mjs');
  await exists('scripts/restore-check.mjs');
  await exists('.github/workflows/backend-quality.yml');

  const backup = await read('scripts/backup-postgres.mjs');
  const restore = await read('scripts/restore-check.mjs');
  const workflow = await read('.github/workflows/backend-quality.yml');
  const packageJson = await read('package.json');
  const packageManifest = JSON.parse(packageJson);
  const deployment = await read('docs/backend/DEPLOYMENT.md');
  const roadmap = await read('docs/backend/ROADMAP.md');

  assert.match(backup, /pg_dump/);
  assert.match(backup, /--format.*custom|custom.*format/);
  assert.match(backup, /pg_restore.*--list|--list.*pg_restore/);
  assert.match(backup, /R2_BACKUP_BUCKET/);
  assert.match(backup, /R2_BACKUP_ENDPOINT/);
  assert.match(backup, /R2_BACKUP_ACCESS_KEY/);
  assert.match(backup, /R2_BACKUP_SECRET_KEY/);
  assert.match(backup, /AWS_ACCESS_KEY_ID|R2_ACCESS_KEY_ID/);
  assert.match(backup, /redact|sanitize/i);
  assert.match(backup, /non-zero|exitCode|process\.exitCode/);

  assert.match(restore, /pg_restore/);
  assert.match(restore, /--exit-on-error/);
  assert.match(restore, /RESTORE_DATABASE_URL/);
  assert.match(restore, /production|PRODUCTION/);
  assert.match(restore, /redact|sanitize/i);

  assert.match(workflow, /pull_request/);
  assert.match(workflow, /branches:\s*\[?main\]?/);
  assert.match(workflow, /tags:\s*\[?['"]v\*['"]\]?/);
  assert.match(workflow, /concurrency:/);
  assert.match(workflow, /cancel-in-progress:\s*true/);
  assert.match(workflow, /timeout-minutes:/);
  for (const stage of [
    'pnpm db:verify',
    'pnpm rbac:init',
    'pnpm build',
    'pnpm test',
    'pnpm test:backend',
    'pnpm audit --audit-level=high',
  ]) {
    assert.match(
      workflow,
      new RegExp(stage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    );
  }
  assert.match(workflow, /postgres:16/);
  assert.match(
    workflow,
    /quality:\s*[\s\S]*?timeout-minutes:\s*60/,
    'isolated per-file database setup needs a quality-job budget above 30 minutes'
  );
  assert.match(workflow, /packages:\s*write/);
  assert.match(workflow, /github\.event_name != 'pull_request'/);
  assert.doesNotMatch(workflow, /docker compose.*deploy|wrangler deploy/);

  for (const script of [
    'test',
    'test:backend',
    'typecheck',
    'check',
    'db:verify',
    'verify',
  ]) {
    assert.match(packageJson, new RegExp(`"${script.replace(':', '\\:')}"`));
  }
  assert.match(packageJson, /"test": "node scripts\/test-suite\.mjs"/);
  assert.match(packageJson, /"check"[^\n]*pnpm test/);
  assert.deepEqual(packageManifest.scripts.verify.split(' && '), [
    'pnpm db:verify',
    'pnpm rbac:init',
    'pnpm build',
    'pnpm check',
    'pnpm audit:dependencies',
  ]);
  assert.match(packageJson, /"backup:postgres"/);
  assert.match(packageJson, /"backup:restore-check"/);
  assert.match(deployment, /backup-postgres\.mjs/);
  assert.match(deployment, /restore-check\.mjs/);
  assert.match(deployment, /backend-quality\.yml/);
  assert.match(
    roadmap,
    /备份\/恢复检查脚本、CI\/CD quality gate、生产人工审批和回滚流程.*已 `IMPLEMENTED`/s
  );
});

test('tools image contains the PostgreSQL and S3 backup clients', async () => {
  const dockerfile = await read('Dockerfile');
  const toolsStage = dockerfile.match(
    /FROM deps AS tools(?<stage>[\s\S]*?)FROM base AS media-runtime/
  )?.groups?.stage;

  assert.ok(toolsStage, 'tools stage must exist');
  assert.match(toolsStage, /apk add --no-cache[^\n]*postgresql16-client/);
  assert.match(toolsStage, /apk add --no-cache[^\n]*aws-cli/);
});
