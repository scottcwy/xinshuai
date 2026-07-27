import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('portfolio isActive filtering stays server-side', async () => {
  const source = await read('src/routes/admin/cases.tsx');

  assert.match(source, /isActive.*params\.set/);
  assert.doesNotMatch(source, /\.filter\(/);
  assert.match(source, /pageSize: String\(PAGE_SIZE\)/);
});

test('portfolio writes invalidate the list query after every mutation', async () => {
  const source = await read('src/routes/admin/cases.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  const calls = source.match(/invalidateAfterMutation\(\)/g)?.length ?? 0;
  assert.ok(calls >= 4, `expected >= 4 invalidation calls, got ${calls}`);
  assert.match(source, /reloadKeys: \[\['admin-portfolio'\]\]/);
  assert.match(source, /invalidateKeys: \[\['admin-portfolio'\]\]/);
  assert.match(hook, /refetchQueries\(\{ queryKey \}\)/);
  assert.match(hook, /invalidateQueries\(\{ queryKey \}\)/);
});

test('portfolio conflicts reload and non-conflict failures retry the same variables', async () => {
  const source = await read('src/routes/admin/cases.tsx');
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

test('portfolio page fail-closes unauthorized requests through shared states', async () => {
  const source = await read('src/routes/admin/cases.tsx');

  assert.match(source, /AdminErrorState/);
  assert.match(source, /handleWriteError/);
  assert.match(source, /retry: false/);
  assert.doesNotMatch(source, /Bearer /);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
});
