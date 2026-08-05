import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

// ── Frozen API contract (API.md "案例、团队、品牌和社交账号" section) ──

test('brand list consumes GET /api/admin/brands with page and isActive filter', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /\/api\/admin\/brands\?\$\{params\}/);
  assert.match(source, /queryKey: \['admin-brands', page, brandFilter\]/);
  assert.match(
    source,
    /if \(brandFilter !== ''\) params\.set\('isActive', brandFilter\)/
  );
  assert.match(source, /page: String\(page\)/);
  assert.match(source, /pageSize: String\(PAGE_SIZE\)/);
  assert.match(source, /placeholderData: keepPreviousData/);
  assert.match(source, /retry: false/);
});

test('brand creation POSTs to /api/admin/brands with frozen fields', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /apiPost<AdminBrand>\(buildBrandUrl\(\), body\)/);
  assert.match(source, /name: value\.name\.trim\(\)/);
  assert.match(source, /logoImageAssetId: value\.logoImageAssetId\.trim\(\)/);
  assert.match(source, /websiteUrl: value\.websiteUrl\.trim\(\)/);
  assert.match(source, /sortOrder: Number\(value\.sortOrder\)/);
  assert.match(source, /isActive: value\.isActive/);
  assert.match(source, /isActive: false/); // create default is hidden
});

test('brand edit uses PATCH /api/admin/brands/:brandId with frozen fields', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(
    source,
    /apiPatch<unknown>\(buildBrandUrl\(brandId\), body\)\.then\(\(response\) =>\s*parseAdminMutationResponse\(response, parseAdminBrand\)\s*\)/
  );
  assert.match(source, /const \{ brandId, \.\.\.body \} = input/);
});

test('brand deletion uses DELETE /api/admin/brands/:brandId', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /apiDelete<AdminBrand>\(buildBrandUrl\(brandId\)\)/);
});

test('brand visibility toggle sends PATCH with only isActive', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(
    source,
    /apiPatch<unknown>\(buildBrandUrl\(input\.brandId\), \{\s*isActive: input\.isActive\s*,?\s*\}\)\.then\(\(response\) =>\s*parseAdminMutationResponse\(response, parseAdminBrand\)\s*\)/
  );
});

test('brand page renders list/error states and shared feedback', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /<DataTable/);
  assert.match(source, /loading=\{listQuery\.isFetching\}/);
  assert.match(source, /error=\{listQuery\.error\}/);
  assert.match(source, /onRefresh=\{/);
  assert.match(source, /columnPreferenceKey="brands"/);
  assert.match(source, /AdminConflictState/);
  assert.match(source, /AdminErrorState/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
  assert.doesNotMatch(source, /\bfetch\b/);
});

test('brand logo uses the shared media asset picker', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /MediaAssetField/);
  assert.match(source, /kind="image"/);
});

test('brand deletion stays explicit without inventing a password field', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.match(source, /DeleteConfirmationDialog/);
  assert.match(source, /confirmText === expectedText/);
  assert.match(source, /admin\.brand\.delete_confirm/);
  assert.doesNotMatch(source, /currentPassword/);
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
  assert.doesNotMatch(types, /\bfetch\b|apiGet/);
  assert.match(types, /parseAdminBrand/);
});

test('brand page sends only the frozen brand fields and avoids fixtures', async () => {
  const source = await read('src/routes/admin/brand.tsx');

  assert.doesNotMatch(source, /\bplatform\b/);
  assert.doesNotMatch(source, /\bhandle\b/);
  assert.doesNotMatch(source, /\/upload/);
  assert.doesNotMatch(source, /\bmock\b|\bfixture\b/i);
  assert.doesNotMatch(source, /@\/modules\//);
  assert.doesNotMatch(source, /@\/core\/db/);
});
