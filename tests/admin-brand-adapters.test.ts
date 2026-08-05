import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

// ── Fail-closed adapter behavior ──

test('brand list keeps pagination stable and filtering server-side', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /placeholderData: keepPreviousData/);
  assert.match(
    source,
    /if \(brandFilter !== ''\) params\.set\('isActive', brandFilter\)/
  );
  assert.doesNotMatch(source, /\.filter\(/);
  assert.match(source, /pageSize: String\(PAGE_SIZE\)/);
});

test('brand create/edit/delete dialogs reset form and mutation state on close', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /closeCreateDialog/);
  assert.match(source, /createMutation\.reset\(\)/);
  assert.match(source, /createForm\.reset\(\)/);
  assert.match(source, /closeEditDialog/);
  assert.match(source, /editMutation\.reset\(\)/);
  assert.match(source, /setEditingBrand\(null\)/);
  assert.match(source, /closeDeleteDialog/);
  assert.match(source, /deleteMutation\.reset\(\)/);
  assert.match(source, /setDeleteConfirmName\(''\)/);
});

test('brand mutations stay disabled while pending to prevent duplicate submits', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /createMutation\.isPending/);
  assert.match(source, /editMutation\.isPending/);
  assert.match(source, /toggleMutation\.isPending/);
  assert.match(source, /deleteMutation\.isPending/);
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
  assert.match(source, /name: z\s*\.string\(\)/);
  assert.match(source, /logoImageAssetId/);
  assert.match(source, /websiteUrl/);
  assert.match(source, /sortOrder/);
  assert.match(source, /https:\/\//);
  assert.match(source, /max\(200/);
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
    /retryWrite\(\[\s*createMutation,\s*editMutation,\s*toggleMutation,\s*deleteMutation\s*,?\s*\]\)/
  );
  assert.match(hook, /mutation\.error === lastError && mutation\.variables/);
  assert.match(hook, /mutation\.mutate\(mutation\.variables\)/);
});

test('brand page fail-closes unauthorized writes through shared error handling', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /AdminErrorState/);
  assert.match(source, /handleWriteError/);
  assert.match(source, /retry: false/);
  assert.match(source, /AdminReadOnlyNotice/);
  assert.doesNotMatch(source, /Bearer /);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
});

test('brand page uses i18n messages and runtime filter labels', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /import.*tDynamic/);
  assert.match(source, /tDynamic\(filter\.labelKey\)/);
  assert.match(source, /m\['admin\.brand\.title'\]\(\)/);
  assert.match(source, /m\['admin\.brand\.created'\]\(\)/);
  assert.doesNotMatch(source, /tableLabel="品牌列表"/);
});
