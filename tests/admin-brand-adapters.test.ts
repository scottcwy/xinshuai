import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('brand list filtering stays server-side', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /isActive.*params\.set/);
  assert.doesNotMatch(source, /\.filter\(/);
  assert.match(source, /pageSize: String\(PAGE_SIZE\)/);
});

test('brand writes invalidate the list query after every mutation', async () => {
  const source = await read('src/routes/admin/brand.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /invalidateAfterMutation/);
  assert.match(source, /invalidateKeys: \[\['admin-brands'\]\]/);
  assert.match(hook, /invalidateQueries\(\{ queryKey \}\)/);
  const invalidateCalls =
    source.match(/invalidateAfterMutation\(\)/g)?.length ?? 0;
  assert.ok(
    invalidateCalls >= 4,
    `expected >= 4 invalidation calls, got ${invalidateCalls}`
  );
});

test('brand form validates https URLs and server-compatible bounds', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /brandSchema/);
  assert.match(source, /name: z\.string\(\)\.min\(1/);
  assert.match(source, /logoImageAssetId/);
  assert.match(source, /websiteUrl/);
  assert.match(source, /sortOrder/);
  assert.match(source, /https:\/\//);
  assert.match(source, /max\(2048/);
  assert.match(source, /max\(128/);
});

test('brand conflicts expose reload while other failures retain retry variables', async () => {
  const source = await read('src/routes/admin/brand.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /reloadAfterWriteConflict/);
  assert.match(source, /reloadKeys: \[\['admin-brands'\]\]/);
  assert.match(hook, /refetchQueries\(\{ queryKey \}\)/);
  assert.match(source, /retryLastWrite/);
  assert.match(
    source,
    /retryWrite\(\[\s*createMutation,\s*editMutation,\s*toggleActiveMutation,\s*deleteMutation,\s*\]\)/
  );
  assert.match(hook, /mutation\.error === lastError && mutation\.variables/);
  assert.match(hook, /mutation\.mutate\(mutation\.variables\)/);
});

test('brand page fail-closes unauthorized writes through shared error handling', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /AdminErrorState/);
  assert.match(source, /handleWriteError/);
  assert.match(source, /retry: false/);
  assert.doesNotMatch(source, /Bearer /);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
});
