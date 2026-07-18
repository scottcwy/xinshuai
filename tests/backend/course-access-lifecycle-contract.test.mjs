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

test('course access lifecycle service keeps manual grants append-only and transactional', async () => {
  const serviceExists = await exists(
    'src/modules/course-access/lifecycle-service.ts'
  );
  assert.equal(serviceExists, true, 'grant lifecycle service must exist');
  if (!serviceExists) return;

  const service = await read('src/modules/course-access/lifecycle-service.ts');
  assert.match(service, /db\(\)\.transaction/);
  assert.match(service, /courseAccessGrant/);
  assert.match(service, /sourceType.*manual/);
  assert.match(service, /startsAt/);
  assert.match(service, /expiresAt/);
  assert.match(service, /revokedAt/);
  assert.match(service, /auditLog/);
  assert.match(service, /max|latest|expiresAt/);
  assert.match(service, /assertCourseAccessGrantSourceType/);
  assert.doesNotMatch(service, /order\b/);
});

test('course access lifecycle routes expose frozen admin and me boundaries', async () => {
  const routes = [
    'src/routes/api/admin/courses/$courseId/access-grants.ts',
    'src/routes/api/admin/access-grants/$grantId/revoke.ts',
    'src/routes/api/me/course-access-grants.ts',
  ];
  for (const path of routes) {
    assert.equal(await exists(path), true, `${path} must exist`);
    const route = await read(path);
    assert.match(
      route,
      /requireActiveSessionUser|requirePermission|requireAdminPermission/
    );
    assert.match(route, /respData|respPage/);
  }

  const revoke = await read(
    'src/routes/api/admin/access-grants/$grantId/revoke.ts'
  );
  assert.match(revoke, /verifyCurrentPassword/);
  assert.match(revoke, /requireSafeMutationOrigin/);
  assert.match(revoke, /POST/);
});

test('course access lifecycle contract keeps stable validation and conflict errors', async () => {
  const response = await read('src/lib/resp.ts');
  assert.match(response, /COURSE_ACCESS_GRANT_INVALID: 400/);
  assert.match(response, /ACCESS_GRANT_STATE_CONFLICT: 409/);
  assert.match(response, /COURSE_ACCESS_GRANT_INVALID:/);
  assert.match(response, /ACCESS_GRANT_STATE_CONFLICT:/);

  const api = await read('docs/backend/API.md');
  assert.match(api, /POST `?\/api\/admin\/courses\/:courseId\/access-grants/);
  assert.match(api, /POST `?\/api\/admin\/access-grants\/:grantId\/revoke/);
  assert.match(api, /course_access_grant.*追加|每次.*独立记录/s);
});

test('course access grant source type is a closed historical vocabulary', async () => {
  const policy = await import('../../src/modules/course-access/policy.ts');

  assert.equal(typeof policy.assertCourseAccessGrantSourceType, 'function');
  assert.equal(policy.assertCourseAccessGrantSourceType('manual'), 'manual');
  assert.equal(policy.assertCourseAccessGrantSourceType('order'), 'order');
  assert.equal(
    policy.assertCourseAccessGrantSourceType('compensation'),
    'compensation'
  );
  assert.equal(policy.assertCourseAccessGrantSourceId('manual', null), null);
  assert.equal(
    policy.assertCourseAccessGrantSourceId('order', 'order-id'),
    'order-id'
  );
  assert.throws(
    () => policy.assertCourseAccessGrantSourceType('unknown'),
    (error) => error?.code === 'COURSE_ACCESS_GRANT_INVALID'
  );
  assert.throws(
    () => policy.assertCourseAccessGrantSourceId('order', null),
    (error) => error?.code === 'COURSE_ACCESS_GRANT_INVALID'
  );
});
