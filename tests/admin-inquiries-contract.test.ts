import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('inquiries page consumes the frozen list and detail endpoints', async () => {
  const source = await read('src/routes/admin/inquiries.tsx');

  assert.match(source, /apiGet<PageResult<unknown>>/);
  assert.match(source, /\/api\/admin\/inquiries\?/);
  assert.match(source, /\/api\/admin\/inquiries\/\$\{encodeURIComponent/);
  assert.match(source, /pageSize: PAGE_SIZE/);
  assert.match(source, /search/);
  assert.match(source, /service/);
  assert.match(source, /isRead/);
  assert.match(source, /deleted/);
  assert.match(source, /from/);
  assert.match(source, /to/);
  assert.match(source, /keepPreviousData/);
  assert.match(source, /retry: false/);
  assert.match(source, /DataTable/);
  assert.match(source, /tableLabel="商务留言列表"/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
});

test('inquiries page exposes read, soft-delete, restore and conflict states', async () => {
  const source = await read('src/routes/admin/inquiries.tsx');

  assert.match(source, /apiPatch<unknown>/);
  assert.match(source, /\{ isRead: input\.isRead \}/);
  assert.match(source, /apiDelete<unknown>/);
  assert.match(source, /\/restore/);
  assert.match(source, /AdminConflictState/);
  assert.match(source, /onReload=\{onReload\}/);
  assert.match(source, /retryRead/);
  assert.match(source, /retryDelete/);
  assert.match(source, /retryRestore/);
  assert.match(source, /invalidateQueries\(\{ queryKey: \['admin-inquiries'\]/);
  assert.match(source, /请输入“删除”确认/);
  assert.match(source, /disabled=\{[^}]*deleteConfirmation/);
});

test('inquiries page keeps filter draft separate and validates dates before querying', async () => {
  const source = await read('src/routes/admin/inquiries.tsx');

  assert.match(source, /draftFilters/);
  assert.match(source, /setFilters/);
  assert.match(source, /validateDateRange\(/);
  assert.match(source, /setPage\(1\)/);
  assert.match(source, /toIso\(draftFilters\.from\)/);
  assert.match(source, /toIso\(draftFilters\.to\)/);
});
