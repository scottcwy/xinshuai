import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

const read = (path) => readFile(new URL(path, root), 'utf8');

async function exists(path) {
  try {
    await access(new URL(path, root));
    return true;
  } catch {
    return false;
  }
}

test('backend integration preflight assets are explicit and contract-safe', async () => {
  assert.equal(await exists('docs/backend/INTEGRATION.md'), true);
  assert.equal(await exists('scripts/seed-integration.ts'), true);
  assert.equal(await exists('scripts/integration-smoke.mjs'), true);

  const [doc, seed, smoke, packageJson] = await Promise.all([
    read('docs/backend/INTEGRATION.md'),
    read('scripts/seed-integration.ts'),
    read('scripts/integration-smoke.mjs'),
    read('package.json'),
  ]);

  for (const endpoint of [
    '/health/live',
    '/health/ready',
    '/api/admin/permissions',
    '/api/admin/courses',
    '/api/admin/course-orders',
    '/api/me/courses',
    '/api/me/courses/:courseId/progress',
    '/api/admin/audit-logs',
    '/api/admin/alerts',
    '/api/admin/exports/audit-logs.csv',
    '/api/me/permissions',
    '/api/me/profile',
    '/api/admin/roles/:roleId/permissions',
    '/api/admin/users/:userId',
    '/api/admin/site-content/site-config/preview',
    '/api/admin/site-content/site-config/versions',
    '/api/public/courses',
    '/api/public/courses/:courseId',
    '/api/public/site-config',
    '/api/public/home-content',
  ]) {
    assert.equal(doc.includes(endpoint), true, 'missing endpoint: ' + endpoint);
  }

  assert.match(doc, /Cookie Session/);
  assert.match(doc, /credentials: include/);
  assert.match(doc, /Origin/);
  assert.match(doc, /currentPassword/);
  assert.match(doc, /INTEGRATION_ADMIN_EMAIL/);
  assert.match(doc, /INTEGRATION_LEARNER_EMAIL/);
  assert.match(doc, /PLANNED|未冻结/);

  assert.match(seed, /INTEGRATION_SEED_ALLOW/);
  assert.match(seed, /db\(\)\.transaction/);
  assert.match(seed, /emailVerified/);
  assert.match(seed, /courseAccessGrant/);
  assert.match(seed, /courseOrder/);
  assert.doesNotMatch(
    seed,
    /insert\(user\)|insert\(session\)|insert\(account\)/
  );

  assert.match(smoke, /set-cookie|cookie/i);
  assert.match(smoke, /origin/i);
  assert.match(smoke, /message/);
  assert.match(smoke, /data\.items/);
  assert.match(smoke, /pageSize/);
  assert.match(smoke, /401/);
  assert.match(smoke, /403/);
  assert.match(smoke, /404/);
  assert.match(smoke, /409/);
  assert.match(smoke, /400/);
  assert.doesNotMatch(smoke, /Authorization\s*:\s*Bearer/i);
  assert.doesNotMatch(smoke, /\/api\/admin\/me\/permissions/);
  assert.match(smoke, /\/api\/me\/permissions/);
  assert.match(smoke, /\/api\/me\/profile/);
  assert.match(smoke, /\/api\/admin\/users\//);
  assert.match(smoke, /\/api\/admin\/roles\/.*\/permissions/);
  assert.match(smoke, /\/api\/public\/courses/);
  assert.match(smoke, /\/api\/public\/site-config/);
  assert.match(smoke, /\/api\/public\/home-content/);
  assert.match(smoke, /INTEGRATION_MEDIA_SMOKE/);
  assert.match(smoke, /\/api\/admin\/media-assets/);
  assert.doesNotMatch(smoke, /\/api\/admin\/storage\/capacity/);
  assert.match(smoke, /submission-attachments/);
  assert.match(smoke, /playback-token/);

  assert.match(packageJson, /integration:seed/);
  assert.match(packageJson, /integration:smoke/);
});
