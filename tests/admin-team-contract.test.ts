import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('team page consumes the frozen paginated CRUD contract', async () => {
  const source = await read('src/routes/admin/team.tsx');

  assert.match(source, /\/api\/admin\/team\?/);
  assert.match(source, /\/api\/admin\/team\/\$\{/);
  assert.match(source, /apiPost\('\/api\/admin\/team'/);
  assert.match(source, /apiPatch(?:<[^>]+>)?\(/);
  assert.match(source, /apiDelete\([^)]*\/api\/admin\/team\/\$\{/);
  assert.match(source, /queryKey: \['admin-team', page, isActiveFilter\]/);
  assert.match(source, /placeholderData: keepPreviousData/);
  assert.match(source, /retry: false/);

  for (const field of [
    'name',
    'role',
    'location',
    'experience',
    'education',
    'honors',
    'bio',
    'experienceItems',
    'portraitImageAssetId',
    'portfolioCaseIds',
    'sortOrder',
    'isActive',
  ]) {
    assert.match(source, new RegExp(field));
  }

  assert.match(source, /<DataTable/);
  assert.match(source, /loading=\{listQuery\.isFetching\}/);
  assert.match(source, /error=\{listQuery\.error\}/);
  assert.match(source, /onRefresh=\{/);
  assert.match(source, /columnPreferenceKey="team"/);
  assert.match(source, /tableLabel="团队成员列表"/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
});

test('team page uses fixed text and relation editors with shared error states', async () => {
  const source = await read('src/routes/admin/team.tsx');
  const formFields = await read('src/routes/admin/-team-form-fields.tsx');

  assert.match(source, /from '@\/lib\/api-client'/);
  assert.match(source, /apiGet</);
  assert.match(source, /apiPost\(/);
  assert.match(source, /apiPatch(?:<[^>]+>)?\(/);
  assert.match(source, /apiDelete\(/);
  assert.match(source, /useForm/);
  assert.match(formFields, /TextField/);
  assert.match(formFields, /Textarea/);
  assert.match(source, /AdminConflictState/);
  assert.match(source, /AdminErrorState/);
  assert.match(source, /experienceItems/);
  assert.match(source, /portfolioCaseIds/);
  assert.match(source, /fetchAllPages/);
});

test('team page exposes typed repeatable experience items and case selection', async () => {
  const source = await read('src/routes/admin/team.tsx');
  const formFields = await read('src/routes/admin/-team-form-fields.tsx');
  const shared = await read('src/routes/admin/-team-shared.tsx');

  assert.match(source, /experienceItems/);
  assert.match(formFields, /最多 20/);
  assert.match(source, /portfolioCaseIds/);
  assert.match(source, /案例/);
  assert.match(formFields, /Checkbox/);
  for (const file of [source, formFields, shared]) {
    assert.doesNotMatch(file, /JSON 编辑器|页面搭建器/);
  }
});

test('team deletion names the target and confirms the soft-delete consequence', async () => {
  const source = await read('src/routes/admin/team.tsx');
  const deleteDialog = await read('src/routes/admin/-team-delete-dialog.tsx');

  assert.match(source, /DeleteConfirmationDialog/);
  assert.match(deleteDialog, /confirmText === expectedText/);
  assert.match(deleteDialog, /请输入成员姓名/);
  assert.match(deleteDialog, /操作后果/);
  assert.doesNotMatch(source, /currentPassword/);
  assert.doesNotMatch(deleteDialog, /currentPassword/);
});

test('team writes preserve input, block duplicate submissions, and invalidate queries', async () => {
  const source = await read('src/routes/admin/team.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /createMutation\.isPending/);
  assert.match(source, /editMutation\.isPending/);
  assert.match(source, /toggleActiveMutation\.isPending/);
  assert.match(source, /deleteMutation\.isPending/);
  assert.match(source, /retryLastWrite/);
  assert.match(hook, /\.variables/);
  assert.match(source, /invalidateAfterMutation/);
  assert.match(source, /invalidateKeys: \[\['admin-team'\]/);
  assert.match(hook, /invalidateQueries\(\{ queryKey \}\)/);
});

test('team type mirrors the frozen admin response shape', async () => {
  const types = await read('src/routes/admin/-team-types.ts');

  assert.match(types, /AdminTeamMember/);
  for (const field of [
    'id',
    'name',
    'role',
    'location',
    'experience',
    'education',
    'honors',
    'bio',
    'experienceItems',
    'portraitImageAssetId',
    'portfolioCaseIds',
    'sortOrder',
    'isActive',
    'createdAt',
    'updatedAt',
  ]) {
    assert.match(types, new RegExp(field));
  }
  assert.doesNotMatch(types, /\bfetch\b|apiGet/);
  assert.match(types, /parseAdminTeamMember/);
});
