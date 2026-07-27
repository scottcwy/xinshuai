import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('brand page consumes the frozen paginated CRUD contract', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /\/api\/admin\/brands\?/);
  assert.match(source, /\/api\/admin\/brands\/\$\{/);
  assert.match(source, /apiPost\('\/api\/admin\/brands'/);
  assert.match(source, /apiPatch\([^)]*\/api\/admin\/brands\/\$\{/);
  assert.match(source, /apiDelete\([^)]*\/api\/admin\/brands\/\$\{/);
  assert.match(source, /queryKey: \['admin-brands', page, isActiveFilter\]/);
  assert.match(source, /placeholderData: keepPreviousData/);
  assert.match(source, /retry: false/);

  for (const field of [
    'name',
    'logoImageAssetId',
    'websiteUrl',
    'sortOrder',
    'isActive',
  ]) {
    assert.match(source, new RegExp(field));
  }

  assert.match(source, /<DataTable/);
  assert.match(source, /loading=\{listQuery\.isFetching\}/);
  assert.match(source, /error=\{listQuery\.error\}/);
  assert.match(source, /onRefresh=\{/);
  assert.match(source, /columnPreferenceKey="brands"/);
  assert.match(source, /tableLabel="品牌列表"/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
  assert.doesNotMatch(source, /\bfetch\b/);
});

test('brand page uses the shared client, forms, and shared error states', async () => {
  const source = await read('src/routes/admin/brand.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /from '@\/lib\/api-client'/);
  assert.match(source, /apiGet</);
  assert.match(source, /apiPost\(/);
  assert.match(source, /apiPatch\(/);
  assert.match(source, /apiDelete\(/);
  assert.match(source, /useForm/);
  assert.match(source, /TextField/);
  assert.match(source, /AdminConflictState/);
  assert.match(source, /AdminErrorState/);
  assert.match(hook, /error instanceof ApiError && error\.isConflict/);
});

test('brand page keeps high-risk deletion explicit without inventing a password field', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /DeleteConfirmationDialog/);
  assert.match(source, /confirmText === expectedText/);
  assert.match(source, /请输入品牌名称/);
  assert.match(source, /操作后果/);
  assert.doesNotMatch(source, /currentPassword/);
});

test('brand page preserves form state and disables duplicate writes', async () => {
  const source = await read('src/routes/admin/brand.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /createMutation\.isPending/);
  assert.match(source, /editMutation\.isPending/);
  assert.match(source, /toggleActiveMutation\.isPending/);
  assert.match(source, /deleteMutation\.isPending/);
  assert.match(source, /retryLastWrite/);
  assert.match(hook, /\.variables/);
});

test('brand page sends only the frozen brand fields', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.doesNotMatch(source, /\bplatform\b/);
  assert.doesNotMatch(source, /\bhandle\b/);
  assert.doesNotMatch(source, /\/api\/admin\/media-assets/);
  assert.doesNotMatch(source, /\/upload/);
  assert.doesNotMatch(source, /\bmock\b|\bfixture\b/i);
});

test('brand type mirrors the frozen admin response shape', async () => {
  const types = await read('src/routes/admin/-brand-types.ts');

  assert.match(types, /AdminBrand/);
  for (const field of [
    'id',
    'name',
    'logoImageAssetId',
    'websiteUrl',
    'sortOrder',
    'isActive',
    'createdAt',
    'updatedAt',
  ]) {
    assert.match(types, new RegExp(field));
  }
  assert.doesNotMatch(types, /\bfetch\b|apiGet|export function/);
});
