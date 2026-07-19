import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('users page uses the frozen list endpoint and shared table states', async () => {
  const users = await read('src/routes/admin/users.tsx');
  const table = await read('src/components/data-table.tsx');

  assert.match(users, /pageQuery\('\/api\/admin\/users'/);
  assert.match(users, /queryKey: \['admin-users', page, debouncedSearch\]/);
  assert.match(users, /loading=\{listQuery\.isFetching\}/);
  assert.match(users, /error=\{listQuery\.error\}/);
  assert.match(users, /onRefresh=\{\(\) => listQuery\.refetch\(\)\}/);
  assert.match(table, /error \? \(/);
  assert.match(table, /loading && data\.length === 0/);
  assert.match(table, /<AdminErrorState/);
  assert.match(table, /retrying=\{busy\}/);
});

test('users page does not guess unfrozen fields or write role assignments', async () => {
  const users = await read('src/routes/admin/users.tsx');

  assert.match(users, /AdminPageHeader/);
  assert.match(users, /status、roles、tags/);
  assert.match(users, /disabled/);
  assert.doesNotMatch(users, /user\.status|user\.roles|user\.tags/);
  assert.doesNotMatch(users, /\/api\/admin\/users\/\$\{[^}]+\}\/roles/);
});
