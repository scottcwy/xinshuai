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
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /invalidateAfterMutation/);
  assert.match(source, /reloadKeys: \[\['admin-team'\]\]/);
  assert.match(
    source,
    /invalidateKeys: \[\['admin-team'\], \['admin-portfolio-options'\]\]/
  );
  assert.match(hook, /refetchQueries\(\{ queryKey \}\)/);
  assert.match(hook, /invalidateQueries\(\{ queryKey \}\)/);
});

test('team conflicts reload and failures retry the same mutation variables', async () => {
  const source = await read('src/routes/admin/team.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /reloadAfterWriteConflict/);
  assert.match(source, /retryLastWrite/);
  assert.match(
    source,
    /retryWrite\(\[\s*createMutation,\s*editMutation,\s*toggleActiveMutation,\s*deleteMutation,\s*\]\)/
  );
  assert.match(hook, /mutation\.error === lastError && mutation\.variables/);
  assert.match(hook, /mutation\.mutate\(mutation\.variables\)/);
});
