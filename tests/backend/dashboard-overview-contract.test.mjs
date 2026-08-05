import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('dashboard overview freezes seven permission-aware database projections', async () => {
  await access(new URL('src/modules/dashboard/service.ts', root));
  await access(new URL('src/routes/api/admin/dashboard/overview.ts', root));

  const [service, route, api] = await Promise.all([
    read('src/modules/dashboard/service.ts'),
    read('src/routes/api/admin/dashboard/overview.ts'),
    read('docs/backend/API.md'),
  ]);

  for (const field of [
    'pendingReviews',
    'unreadInquiries',
    'failedMediaJobs',
    'unresolvedAlerts',
    'courses',
    'learners',
    'orders',
  ]) {
    assert.match(service, new RegExp(`\\b${field}\\b`));
  }

  for (const permission of [
    'submissions.read',
    'inquiries.read',
    'media.read',
    'alerts.read',
    'courses.read',
    'progress.read',
    'course-orders.read',
  ]) {
    assert.match(service, new RegExp(permission.replace('.', '\\.')));
  }

  for (const fact of [
    'submission',
    'submissionReview',
    'inquiry',
    'mediaJob',
    'systemAlert',
    'course',
    'courseAccessGrant',
    'lessonProgress',
    'videoProgress',
    'courseOrder',
  ]) {
    assert.match(service, new RegExp(`\\b${fact}\\b`));
  }

  assert.match(service, /activeLast30Days/);
  assert.match(service, /published/);
  assert.match(service, /unpublished/);
  assert.match(service, /pending/);
  assert.match(service, /courseTeacher/);
  assert.match(service, /isAdmin/);
  assert.doesNotMatch(service, /storageCapacity|storage_capacity/);

  assert.match(route, /requirePermission\(request, 'admin\.access'\)/);
  assert.match(route, /getCurrentUserPermissions/);
  assert.match(route, /getDashboardOverview/);
  assert.match(route, /Cache-Control.*no-store/s);

  assert.match(api, /GET \/api\/admin\/dashboard\/overview/);
  assert.match(api, /权限不足.*null|null.*权限不足/s);
  assert.match(api, /30 天/);
});

test('dashboard serializes the active learner cutoff for raw SQL parameters', async () => {
  const { dashboardActiveSince } =
    await import('../../src/modules/dashboard/service.ts');

  const cutoff = dashboardActiveSince(new Date('2026-07-28T09:00:00.000Z'));

  assert.equal(typeof cutoff, 'string');
  assert.equal(cutoff, '2026-06-28T09:00:00.000Z');
});

test('dashboard learner scopes use the actual column for each SQL alias', async () => {
  const service = await read('src/modules/dashboard/service.ts');

  assert.match(
    service,
    /const accessScope = aliasScope\(\s*sql\.raw\('cag'\),\s*'course_id'/
  );
  assert.match(
    service,
    /const lessonScope = aliasScope\(\s*sql\.raw\('c'\),\s*'id'/
  );
  assert.match(
    service,
    /const submissionScope = aliasScope\(\s*sql\.raw\('a'\),\s*'course_id'/
  );
  assert.doesNotMatch(service, /AND c\.course_id/);
});

test('dashboard route does not expose internal query errors', async () => {
  const route = await read('src/routes/api/admin/dashboard/overview.ts');

  assert.match(
    route,
    /if \(code === 'INTERNAL_ERROR'\) return respErr\(code\)/
  );
});
