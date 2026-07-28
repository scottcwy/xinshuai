import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('learner progress page exposes real course, learner, and status filters', async () => {
  const [page, types] = await Promise.all([
    read('src/routes/admin/learner-progress.tsx'),
    read('src/routes/admin/-learner-progress-types.ts'),
  ]);

  assert.match(page, /\/api\/admin\/learner-progress/);
  assert.match(page, /DataTable/);
  assert.match(page, /PageResult<AdminLearnerProgress>/);
  assert.match(page, /courseId/);
  assert.match(page, /search/);
  assert.match(page, /status/);
  assert.match(page, /not_started/);
  assert.match(page, /review_pending/);
  assert.match(page, /AdminEmptyState/);
  assert.doesNotMatch(page, /AdminContractRoutePage/);
  assert.doesNotMatch(page, /管理后台 API 尚未定义/);
  assert.doesNotMatch(page, /@\/modules\//);

  assert.match(types, /AdminLearnerProgressStatus/);
  assert.match(types, /completedRequiredLessons/);
  assert.match(types, /requiredLessons/);
  assert.match(types, /pendingAssignments/);
  assert.match(types, /lastActivityAt/);
});
