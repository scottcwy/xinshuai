import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('team isActive filtering stays server-side', async () => {
  const source = await read('src/routes/admin/team.tsx');

  assert.match(source, /isActive.*params\.set/);
  assert.doesNotMatch(source, /\.filter\(/);
  assert.match(source, /pageSize: String\(PAGE_SIZE\)/);
});

test('team case selector reads all frozen portfolio pages', async () => {
  const source = await read('src/routes/admin/team.tsx');

  assert.match(source, /fetchAllPages/);
  assert.match(source, /\/api\/admin\/portfolio/);
  assert.match(source, /site-content\.read/);
});

test('team writes invalidate list and portfolio option queries', async () => {
  const source = await read('src/routes/admin/team.tsx');

  assert.match(source, /invalidateAfterMutation/);
  assert.match(source, /admin-team/);
  assert.match(source, /admin-portfolio-options/);
  assert.match(source, /refetchQueries\(\{ queryKey: \['admin-team'\] \}\)/);
});

test('team conflicts reload and failures retry the same mutation variables', async () => {
  const source = await read('src/routes/admin/team.tsx');

  assert.match(source, /reloadAfterWriteConflict/);
  assert.match(source, /retryLastWrite/);
  assert.match(source, /createMutation\.variables/);
  assert.match(source, /editMutation\.variables/);
  assert.match(source, /deleteMutation\.variables/);
});
