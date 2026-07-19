import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = () =>
  readFile(new URL('src/routes/admin/course-access.tsx', root), 'utf8');

test('course access page consumes only the frozen grant endpoints', async () => {
  const source = await read();

  assert.match(
    source,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(input\.courseId\)\}\/access-grants/
  );
  assert.match(
    source,
    /\/api\/admin\/access-grants\/\$\{encodeURIComponent\(input\.grantId\)\}\/revoke/
  );
  assert.doesNotMatch(source, /\/api\/admin\/orders/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
});

test('course access page renders the historical fields and server pagination', async () => {
  const source = await read();

  for (const field of [
    'sourceType',
    'sourceId',
    'startsAt',
    'expiresAt',
    'grantedBy',
    'reason',
    'revokedAt',
    'revokedBy',
    'revokeReason',
  ]) {
    assert.match(source, new RegExp(field));
  }
  assert.match(source, /PageResult<CourseAccessGrant>/);
  assert.match(source, /pageSize: String\(PAGE_SIZE\)/);
  assert.match(source, /tableLabel="课程访问资格流水"/);
});

test('manual grants and revocation send the frozen mutation bodies', async () => {
  const source = await read();

  assert.match(source, /userId: input\.userId/);
  assert.match(source, /days: input\.days/);
  assert.match(source, /reason: input\.reason/);
  assert.match(source, /currentPassword: input\.currentPassword/);
  assert.match(source, /grantSchema/);
  assert.match(source, /max\(2000/);
});

test('high-risk revoke UI keeps target, impact, password, and conflict reload', async () => {
  const source = await read();

  assert.match(source, /目标用户/);
  assert.match(source, /操作后果/);
  assert.match(source, /id="revoke-access-password"/);
  assert.match(source, /AdminConflictState/);
  assert.match(source, /onReload=\{onReload\}/);
  assert.match(source, /disabled=\{revokeMutation\.isPending\}/);
});

test('successful writes invalidate the selected course grant query and errors keep form state', async () => {
  const source = await read();

  assert.match(
    source,
    /invalidateQueries\(\{\s*queryKey: \['admin-course-access-grants', variables\.courseId\]/s
  );
  assert.match(source, /grantForm\.reset\(\);/);
  assert.match(source, /MutationFeedback/);
  assert.doesNotMatch(source, /onError:\s*\(\)\s*=>\s*grantForm\.reset/);
});
