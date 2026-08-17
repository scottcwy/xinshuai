import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path = 'src/routes/admin/course-access.tsx') =>
  readFile(new URL(path, root), 'utf8');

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
  assert.match(source, /PageResult<CourseAccessGrantWithUser>/);
  assert.match(source, /pageSize: String\(PAGE_SIZE\)/);
  assert.match(source, /tableLabel="课程访问资格流水"/);
});

test('course access page renders the gifted recipient user identity', async () => {
  const source = await read();

  assert.match(source, /被赠送用户/);
  assert.match(source, /userName/);
  assert.match(source, /userEmail/);
  assert.match(source, /revokingGrant\.userName/);
  assert.doesNotMatch(source, /当前课程用户/);
});

test('course access selector reads every course page before filtering restricted courses', async () => {
  const source = await read();

  assert.match(source, /fetchAllPages/);
  assert.match(source, /pageQuery\('\/api\/admin\/courses'/);
  assert.doesNotMatch(source, /最多读取前/);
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

test('manual grants offer an existing user candidate without exposing ID fallback', async () => {
  const source = await read();
  const picker = await read('src/routes/admin/-admin-entity-pickers.tsx');

  assert.match(source, /AdminUserSearchPicker/);
  assert.match(picker, /users\.read/);
  assert.doesNotMatch(picker, /用户 ID|手动输入用户 ID|保留手动输入/);
});

test('manual grant picker preserves TanStack Form blur and validation feedback', async () => {
  const source = await read();
  const picker = await read('src/routes/admin/-admin-entity-pickers.tsx');

  assert.match(source, /getAdminFieldError/);
  assert.match(source, /onBlur=\{field\.handleBlur\}/);
  assert.match(picker, /error\?: string/);
  assert.match(picker, /onBlur\?: \(\) => void/);
  assert.match(picker, /aria-invalid=\{Boolean\(error\)\}/);
  assert.match(picker, /error &&/);
});
