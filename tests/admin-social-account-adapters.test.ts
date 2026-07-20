import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('social-accounts adapters fail closed — no raw fetch', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // Must import api-client
  assert.match(source, /@\/lib\/api-client/);
  // Must not call raw fetch
  assert.doesNotMatch(source, /\bfetch\(/);
});

test('social-accounts adapters fail closed — no second request layer', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // api-client is the only transport
  const apiClientCalls = ['apiGet', 'apiPost', 'apiPatch', 'apiDelete'];
  for (const fn of apiClientCalls) {
    assert.match(source, new RegExp(fn));
  }

  // No custom wrapper or secondary request layer
  assert.doesNotMatch(source, /\brequest\(/);
  assert.doesNotMatch(source, /\baxios\b/);
  assert.doesNotMatch(source, /\bsuperagent\b/);
  assert.doesNotMatch(source, /\bky\b/);
  assert.doesNotMatch(source, /got\b/);
});

test('social-accounts adapters fail closed — no guessed endpoints or fields', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // Only the frozen endpoints
  assert.match(source, /\/api\/admin\/social-accounts/);

  // Must NOT reference endpoints outside the contract
  assert.doesNotMatch(source, /\/api\/public\/social-accounts/);
  assert.doesNotMatch(source, /\/api\/admin\/social-links/);

  // Must NOT guess fields not in the contract (data contract fields only,
  // not UI component props like description/icon/size on admin-state or buttons)
  assert.doesNotMatch(source, /\bplatform\b/);
  assert.doesNotMatch(source, /\bhandle\b/);
  assert.doesNotMatch(source, /\busername\b/);
  assert.doesNotMatch(source, /\bfollowerCount\b/);
});

test('social-accounts adapters fail closed — no invented media or upload APIs', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  assert.doesNotMatch(source, /\/api\/admin\/media-assets/);
  assert.doesNotMatch(source, /\/api\/admin\/media/);
  assert.doesNotMatch(source, /\/upload/);
  assert.doesNotMatch(source, /\/storage/);
  assert.match(source, /logoImageAssetId/);
});

test('social-accounts adapters fail closed — 401/403 both block writes', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // Errors surface through the shared AdminErrorState which handles 401 → redirect
  assert.match(source, /AdminErrorState/);
  // All errors flow through handleWriteError
  assert.match(source, /handleWriteError/);
});

test('social-accounts adapters fail closed — no mutate without valid form', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // All mutations are gated on form validation (zod onSubmit) before api call
  assert.match(source, /validators: \{ onSubmit: socialAccountSchema \}/);
  // Both create and edit forms use this
  const createFormIdx = source.indexOf('createForm = useForm');
  const editFormIdx = source.indexOf('editForm = useForm');
  assert.ok(createFormIdx > 0, 'createForm must exist');
  assert.ok(editFormIdx > 0, 'editForm must exist');

  // Delete mutation is gated by typed confirmation
  assert.match(source, /canConfirm/);
  assert.match(source, /confirmText === expectedText/);
});

test('social-accounts adapters fail closed — retry reuses same variables', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // retryLastWrite must pass mutation.variables, not new setters
  assert.match(source, /retryLastWrite/);
  assert.match(source, /\.variables/);
});

test('social-accounts adapters fail closed — cache invalidation after every write', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // Invalidate after create, edit, toggle, delete — uses shared invalidateAfterMutation()
  assert.match(source, /invalidateAfterMutation/);
  // Called in all 4 mutation onSuccess handlers
  const invalidateCalls = (source.match(/invalidateAfterMutation\(\)/g) || [])
    .length;
  assert.ok(
    invalidateCalls >= 4,
    `expected >= 4 invalidateAfterMutation calls, got ${invalidateCalls}`
  );
});

test('social-accounts adapters fail closed — state filtering does not bypass server pagination', async () => {
  const source = await read('src/routes/admin/social-links.tsx');

  // isActive filter goes through URL params on the GET, not client-side
  assert.match(source, /isActive.*params\.set/);
  assert.doesNotMatch(source, /\.filter\(/);
});
