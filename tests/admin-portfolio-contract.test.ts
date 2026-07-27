import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('portfolio page consumes the frozen paginated CRUD contract', async () => {
  const source = await read('src/routes/admin/cases.tsx');

  assert.match(source, /\/api\/admin\/portfolio\?/);
  assert.match(source, /\/api\/admin\/portfolio\/\$\{/);
  assert.match(source, /apiPost\('\/api\/admin\/portfolio'/);
  assert.match(source, /apiPatch\([^)]*\/api\/admin\/portfolio\/\$\{/);
  assert.match(source, /apiDelete\([^)]*\/api\/admin\/portfolio\/\$\{/);
  assert.match(source, /queryKey: \['admin-portfolio', page, isActiveFilter\]/);
  assert.match(source, /placeholderData: keepPreviousData/);
  assert.match(source, /retry: false/);

  for (const field of [
    'category',
    'classification',
    'title',
    'client',
    'completedMonth',
    'lead',
    'coverImageAssetId',
    'videoAssetId',
    'overview',
    'sections',
    'sortOrder',
    'isActive',
  ]) {
    assert.match(source, new RegExp(field));
  }

  assert.match(source, /<DataTable/);
  assert.match(source, /loading=\{listQuery\.isFetching\}/);
  assert.match(source, /error=\{listQuery\.error\}/);
  assert.match(source, /onRefresh=\{/);
  assert.match(source, /columnPreferenceKey="portfolio"/);
  assert.match(source, /tableLabel="案例列表"/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
});

test('portfolio page uses shared client, fixed form fields, and error states', async () => {
  const source = await read('src/routes/admin/cases.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /from '@\/lib\/api-client'/);
  assert.match(source, /apiGet</);
  assert.match(source, /apiPost\(/);
  assert.match(source, /apiPatch\(/);
  assert.match(source, /apiDelete\(/);
  assert.match(source, /useForm/);
  assert.match(source, /TextField/);
  assert.match(source, /Textarea/);
  assert.match(source, /AdminConflictState/);
  assert.match(source, /AdminErrorState/);
  assert.match(hook, /error instanceof ApiError && error\.isConflict/);
});

test('portfolio page exposes the fixed category and section editors', async () => {
  const source = await read('src/routes/admin/cases.tsx');

  for (const category of ['AI 工作流', '商业影像', 'AIGC 培训']) {
    assert.match(source, new RegExp(category));
  }
  assert.match(source, /completedMonth/);
  assert.match(source, /sections/);
  assert.match(source, /section/);
  assert.match(source, /items/);
  assert.match(source, /内容最多分为 20 个区块|每个区块最多添加 20 条内容/);
  assert.doesNotMatch(source, /JSON/);
  assert.doesNotMatch(source, /contentHtml/);
  assert.doesNotMatch(source, /richText|富文本|页面搭建器/);
});

test('portfolio deletion names the target and confirms the soft-delete consequence', async () => {
  const source = await read('src/routes/admin/cases.tsx');

  assert.match(source, /DeleteConfirmationDialog/);
  assert.match(source, /confirmText === expectedText/);
  assert.match(source, /请输入案例标题/);
  assert.match(source, /操作后果/);
  assert.doesNotMatch(source, /currentPassword/);
});

test('portfolio writes preserve input, block duplicate submissions, and invalidate queries', async () => {
  const source = await read('src/routes/admin/cases.tsx');
  const hook = await read('src/hooks/use-admin-write-feedback.ts');

  assert.match(source, /createMutation\.isPending/);
  assert.match(source, /editMutation\.isPending/);
  assert.match(source, /toggleActiveMutation\.isPending/);
  assert.match(source, /deleteMutation\.isPending/);
  assert.match(source, /retryLastWrite/);
  assert.match(hook, /\.variables/);
  assert.match(source, /invalidateAfterMutation/);
  assert.match(source, /invalidateKeys: \[\['admin-portfolio'\]\]/);
  assert.match(hook, /invalidateQueries\(\{ queryKey \}\)/);
});

test('portfolio page sends only the frozen fields and no upload API', async () => {
  const source = await read('src/routes/admin/cases.tsx');

  assert.doesNotMatch(source, /\bplatform\b|\bhandle\b|\bdescription\b/);
  assert.doesNotMatch(source, /\/api\/admin\/media-assets/);
  assert.doesNotMatch(source, /\/upload/);
  assert.doesNotMatch(source, /\bmock\b|\bfixture\b/i);
});

test('portfolio type mirrors the frozen admin response shape', async () => {
  const types = await read('src/routes/admin/-portfolio-types.ts');

  assert.match(types, /AdminPortfolioCase/);
  for (const field of [
    'id',
    'category',
    'classification',
    'title',
    'client',
    'completedMonth',
    'lead',
    'coverImageAssetId',
    'videoAssetId',
    'overview',
    'sections',
    'sortOrder',
    'isActive',
    'createdAt',
    'updatedAt',
  ]) {
    assert.match(types, new RegExp(field));
  }
  assert.doesNotMatch(types, /\bfetch\b|apiGet|export function/);
});
