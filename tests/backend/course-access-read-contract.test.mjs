import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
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

test('course access grant schema is historical and indexed for active reads', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    const start = schema.indexOf('export const courseAccessGrant = table(');
    const end = schema.indexOf('export const assignment = table(', start);
    assert.notEqual(start, -1);
    assert.notEqual(end, -1);
    const grantBlock = schema.slice(start, end);
    assert.match(grantBlock, /startsAt: .*starts_at/);
    assert.match(grantBlock, /expiresAt: .*expires_at/);
    assert.match(grantBlock, /revokedAt: .*revoked_at/);
    assert.match(grantBlock, /idx_course_access_grant_active/);
    assert.match(grantBlock, /uq_course_access_grant_source/);
    assert.doesNotMatch(grantBlock, /onDelete: ['"]cascade['"]/);
  }
});

test('active grant policy enforces half-open time range and revocation', async () => {
  const policyExists = await exists('src/modules/course-access/policy.ts');
  assert.equal(policyExists, true, 'course access policy module must exist');
  if (!policyExists) return;

  const policy = await import('../../src/modules/course-access/policy.ts');
  const now = new Date('2026-07-18T12:00:00.000Z');
  const base = {
    startsAt: new Date('2026-07-18T11:00:00.000Z'),
    expiresAt: new Date('2026-07-18T13:00:00.000Z'),
    revokedAt: null,
  };

  assert.equal(policy.isActiveCourseAccessGrant(base, now), true);
  assert.equal(
    policy.isActiveCourseAccessGrant({ ...base, startsAt: now }, now),
    true
  );
  assert.equal(
    policy.isActiveCourseAccessGrant({ ...base, expiresAt: now }, now),
    false
  );
  assert.equal(
    policy.isActiveCourseAccessGrant(
      { ...base, revokedAt: new Date('2026-07-18T11:30:00.000Z') },
      now
    ),
    false
  );
  assert.equal(
    policy.isActiveCourseAccessGrant(
      { ...base, startsAt: new Date('2026-07-18T13:00:00.000Z') },
      now
    ),
    false
  );
});

test('submission service resolves restricted access from the database, not a caller boolean', async () => {
  const service = await read('src/modules/submissions/service.ts');
  assert.match(service, /hasActiveCourseAccess/);
  assert.doesNotMatch(service, /hasActiveAccess\?: boolean/);
  assert.match(service, /COURSE_ACCESS_REQUIRED/);
});

test('course access read service remains separate from lifecycle mutations', async () => {
  const serviceExists = await exists('src/modules/course-access/service.ts');
  assert.equal(serviceExists, true, 'course access service module must exist');
  if (!serviceExists) return;

  const service = await read('src/modules/course-access/service.ts');
  assert.match(service, /hasActiveCourseAccess/);
  assert.match(service, /courseAccessGrant/);
  assert.match(service, /isNull\(courseAccessGrant\.revokedAt\)/);
  assert.match(service, /lte\(courseAccessGrant\.startsAt/);
  assert.match(service, /gt\(courseAccessGrant\.expiresAt/);
  assert.doesNotMatch(service, /createManualCourseAccessGrant/);
  assert.doesNotMatch(service, /revokeCourseAccessGrant/);
  assert.equal(
    await exists('src/modules/course-access/lifecycle-service.ts'),
    true,
    'stage 5 grant lifecycle must be isolated from active lookup'
  );
});

test('tracked PostgreSQL migration contains the read dependency table', async () => {
  const entries = await readdir(new URL('../../drizzle/', import.meta.url));
  const migrations = await Promise.all(
    entries
      .filter((entry) => entry.endsWith('.sql'))
      .map((entry) => read(`drizzle/${entry}`))
  );
  const migration = migrations.join('\n');
  assert.match(migration, /CREATE TABLE "course_access_grant"/);
  assert.match(migration, /idx_course_access_grant_active/);
});
