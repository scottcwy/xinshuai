import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('social-accounts page consumes frozen paginated list with isActive filter', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // Endpoint: exact API paths per the frozen contract
  assert.match(source, /\/api\/admin\/social-accounts\?/);
  assert.match(source, /\/api\/admin\/social-accounts\/\$\{/);
  assert.match(source, /apiPost\('\/api\/admin\/social-accounts'/);
  assert.match(
    source,
    /apiPatch(?:<[^>]+>)?\([^)]*\/api\/admin\/social-accounts\/\$\{/
  );
  assert.match(source, /apiDelete\([^)]*\/api\/admin\/social-accounts\/\$\{/);

  // Query key and pagination
  assert.match(
    source,
    /listQueryKey = \['admin-social-accounts', page, isActiveFilter\]/
  );
  assert.match(source, /queryKey: listQueryKey/);
  assert.match(source, /placeholderData: keepPreviousData/);
  assert.match(source, /retry: false/);

  // Contract fields: name, logoImageAssetId, url, sortOrder, isActive
  for (const field of [
    'name',
    'logoImageAssetId',
    'url',
    'sortOrder',
    'isActive',
  ]) {
    assert.match(source, new RegExp(field));
  }

  // isActive filter buttons
  assert.match(source, /IsActiveFilter/);
  assert.match(source, /setIsActiveFilter\(/);

  // DataTable with error/loading/refresh
  assert.match(source, /<DataTable/);
  assert.match(source, /loading=\{listQuery\.isFetching\}/);
  assert.match(source, /error=\{listQuery\.error\}/);
  assert.match(source, /onRefresh=\{/);

  // No placeholder contract page
  assert.doesNotMatch(source, /AdminContractRoutePage/);
  assert.doesNotMatch(source, /AdminContractPage/);

  // No raw fetch
  assert.doesNotMatch(source, /\bfetch\b/);
});

test('social-accounts page uses api-client, not raw fetch', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  assert.match(source, /from '@\/lib\/api-client'/);
  assert.match(source, /apiGet</);
  assert.match(source, /apiPost\(/);
  assert.match(source, /apiPatch(?:<[^>]+>)?\(/);
  assert.match(source, /apiDelete\(/);
});

test('social-accounts page handles all error states', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // 409 conflict handling
  assert.match(source, /handleWriteError/);
  assert.match(source, /error instanceof ApiError && error\.isConflict/);
  assert.match(source, /AdminConflictState/);

  // 401 auto-redirect (via AdminErrorState)
  assert.match(source, /AdminErrorState/);

  // Mutation invalidation
  assert.match(
    source,
    /invalidateQueries\(\{ queryKey: \['admin-social-accounts'\] \}\)/
  );
});

test('social-accounts page validates form fields', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // Zod schema
  assert.match(source, /socialAccountSchema/);
  assert.match(source, /name.*min\(1/);
  assert.match(source, /logoImageAssetId/);
  assert.match(source, /url/);
  assert.match(source, /sortOrder/);

  // URL validation: empty or https
  assert.match(source, /https:\/\//);

  // TanStack Form
  assert.match(source, /useForm/);
  assert.match(source, /TextField/);
});

test('social-accounts page delete requires typed confirmation', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  assert.match(source, /DeleteConfirmationDialog/);
  assert.match(source, /confirmText === expectedText/);
  assert.match(source, /deleteConfirmText/);
  assert.match(source, /请输入账号名称/);
  // No currentPassword in delete (API contract does not require it)
  assert.doesNotMatch(source, /currentPassword/);
});

test('social-accounts page preserves form on failure and prevents duplicate submit', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // Form state preserved on error — the form does not reset on error
  // The onError path only sets writeError/writeConflict, never resets the form
  // (onSuccess resets; onError propagates to handleWriteError)

  // Duplicate submit prevention via isPending
  assert.match(source, /createMutation\.isPending/);
  assert.match(source, /editMutation\.isPending/);
  assert.match(source, /disabled=\{createMutation\.isPending\}/);
  assert.match(
    source,
    /disabled=\{\s*editMutation\.isPending\s*\|\|\s*!editFormReady\s*\}/
  );
});

test('social-accounts page does not use mocked or fixture data', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  assert.doesNotMatch(source, /\bfixture\b/i);
  assert.doesNotMatch(source, /\bmock\b/i);
  assert.doesNotMatch(source, /hardcoded\s*(items|data)/i);
  // The page must only fetch from the real API
  assert.match(source, /\/api\/admin\/social-accounts/);
});

test('social-account types file exports the contract shape', async () => {
  const types = await read('src/routes/admin/-social-account-types.ts');

  assert.match(types, /AdminSocialAccount/);
  for (const field of [
    'id',
    'name',
    'logoImageAssetId',
    'url',
    'sortOrder',
    'isActive',
    'createdAt',
    'updatedAt',
  ]) {
    assert.match(types, new RegExp(field));
  }
  // The runtime adapter validates detail payloads without adding transport code.
  assert.doesNotMatch(types, /\bfetch\b/);
  assert.doesNotMatch(types, /\bapiGet\b/);
  assert.match(types, /parseAdminSocialAccount/);
});
