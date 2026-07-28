import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('admin overview renders the frozen response instead of contract placeholders', async () => {
  const [page, types] = await Promise.all([
    read('src/routes/admin/index.tsx'),
    read('src/routes/admin/-overview-types.ts'),
  ]);

  assert.match(page, /apiGet<AdminDashboardOverview>/);
  assert.match(page, /pendingReviews/);
  assert.match(page, /activeLast30Days/);
  assert.match(page, /无权查看/);
  assert.doesNotMatch(page, /字段契约待接入/);
  assert.doesNotMatch(page, /AdminContractState/);
  assert.doesNotMatch(page, /@\/modules\//);

  for (const field of [
    'pendingReviews',
    'unreadInquiries',
    'failedMediaJobs',
    'unresolvedAlerts',
    'courses',
    'learners',
    'orders',
  ]) {
    assert.match(types, new RegExp(`\\b${field}\\b`));
  }
});
