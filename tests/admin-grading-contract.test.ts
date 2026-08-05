import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path = 'src/routes/admin/grading.tsx') =>
  readFile(new URL(path, root), 'utf8');
const readDialog = () => read('src/routes/admin/-grading-review-dialog.tsx');
const readShared = () => read('src/routes/admin/-grading-shared.tsx');

test('grading page uses only the frozen unified queue endpoints', async () => {
  const source = await read();

  // GET /api/admin/grading?status=…&courseId=… (cross-course unified queue)
  assert.match(source, /new URLSearchParams/);
  assert.match(source, /params\.set\('courseId', courseIdFilter\)/);
  assert.match(source, /api\/admin\/grading\?\$\{params\}/);

  // GET /api/admin/submissions/:submissionId (detail)
  assert.match(
    source,
    /\/api\/admin\/submissions\/\$\{encodeURIComponent\(activeSubmission!\.id\)\}/
  );

  // GET /api/admin/submissions/:submissionId/reviews
  assert.match(
    source,
    /\/api\/admin\/submissions\/\$\{encodeURIComponent\(activeSubmission!\.id\)\}\/reviews/
  );

  // POST /api/admin/submissions/:submissionId/reviews
  assert.match(
    source,
    /\/api\/admin\/submissions\/\$\{encodeURIComponent\(input\.submissionId\)\}\/reviews/
  );

  // POST /api/admin/submission-reviews/:reviewId/invalidate
  assert.match(
    source,
    /\/api\/admin\/submission-reviews\/\$\{encodeURIComponent\(input\.reviewId\)\}\/invalidate/
  );

  // No mocks or fixtures anywhere in the split
  for (const file of [source, await readDialog(), await readShared()]) {
    assert.doesNotMatch(file, /mock|fixture|fake/i);
    assert.doesNotMatch(file, /AdminContractRoutePage/);
  }
});

test('grading queue derives status server-side and paginates', async () => {
  const source = await read();
  const shared = await readShared();

  assert.match(
    source,
    /'admin-grading-queue', statusFilter, courseIdFilter, page/
  );
  assert.match(source, /pageSize=\$\{PAGE_SIZE\}/);
  assert.match(source, /placeholderData: keepPreviousData/);
  assert.match(source, /courseIdFilter/);
  assert.match(source, /statusFilter/);
  assert.match(source, /setPage\(1\)/);
  assert.match(source, /statusFilter === 'pending'/);
  // Frozen derived filters: pending / reviewed / late / superseded
  for (const value of ['pending', 'reviewed', 'late', 'superseded']) {
    assert.match(shared, new RegExp(`'${value}'`));
    assert.match(source, new RegExp(`'${value}'`));
  }
});

test('grading queue exposes a managed course selector without weakening scope', async () => {
  const source = await read();

  assert.match(source, /courseId: z\.string\(\)\.trim\(\)\.optional\(\)/);
  assert.match(source, /fetchAllPages/);
  assert.match(source, /pageQuery\('\/api\/admin\/courses'/);
  assert.match(source, /aria-label="课程筛选"/);
  assert.match(
    source,
    /navigate\(\{\s*search:\s*\{\s*status: statusParam \?\? undefined,\s*courseId:/
  );
});

test('grading queue surfaces derived status and late badges', async () => {
  const source = await read();
  const shared = await readShared();

  assert.match(source, /statusBadge/);
  assert.match(shared, /待批改/);
  assert.match(shared, /已批改/);
  assert.match(shared, /已过期尝试/);
  assert.match(source, /迟交/);
  assert.match(source, /item\.isLate/);
});

test('grading page exposes loading, empty, error, and permission states', async () => {
  const source = await read();

  assert.match(source, /AdminLoadingState/);
  assert.match(source, /AdminErrorState/);
  assert.match(source, /AdminForbiddenState/);
  assert.match(source, /当前筛选下没有提交/);
  assert.match(source, /title="无批改查看权限"/);
  assert.match(source, /canReadSubmissions/);
});

test('grading page is keyboard-operable and warns on pending', async () => {
  const source = await read();

  assert.match(source, /role="tablist"/);
  assert.match(source, /role="tab"/);
  assert.match(source, /aria-selected/);
  // Card rows are real buttons (clickable + keyboard)
  assert.match(source, /<button/);
  assert.match(source, /onClick=\{\(\) => openSubmission\(item\)\}/);
  // Restrained warning when pending > 0
  assert.match(source, /当前有 \{total\} 份提交等待批改/);
  assert.match(source, /statusFilter === 'pending' && total > 0/);
  assert.match(source, /aria-label="队列筛选"/);
});

test('grading review form retains values on failure and disables duplicate submission', async () => {
  const source = await read();

  assert.match(source, /reviewForm\.reset\(\)/);
  assert.doesNotMatch(source, /onError:\s*\(\)\s*=>\s*reviewForm\.reset/);
  const dialog = await readDialog();
  assert.match(dialog, /disabled=\{reviewMutation\.isPending\}/);
  assert.match(source, /if \(attachmentDownloadMutation\.variables\)/);
  assert.match(source, /reviewMutation\.mutate\(reviewMutation\.variables/);
});

test('grading review submission appends reviews and invalidates affected queries', async () => {
  const source = await read();

  assert.match(source, /queryKey: \['admin-reviews', activeSubmission\?\.id/);
  assert.match(source, /queryKey: \['admin-grading-queue'\]/);
});

test('grading page handles 409 conflict with reload support', async () => {
  const source = await read();

  assert.match(source, /reloadAfterConflict/);
  assert.match(source, /detailQuery\.refetch\(\)/);
});

test('grading page paginates review history instead of truncating at one page', async () => {
  const source = await read();
  const dialog = await readDialog();

  assert.match(source, /reviewsPage/);
  assert.match(
    source,
    /queryKey: \['admin-reviews', activeSubmission\?\.id, reviewsPage\]/
  );
  assert.match(source, /pageSize=\$\{PAGE_SIZE\}/);
  assert.match(source, /setReviewsPage\(1\)/);
  assert.match(dialog, /批改历史/);
});

test('grading review form uses frozen review body shape with rich-text feedback', async () => {
  const source = await read();
  const dialog = await readDialog();
  const shared = await readShared();

  assert.match(source, /reviewSchema/);
  assert.match(source, /grade: input\.grade/);
  assert.match(shared, /grade: z/);
  assert.match(source, /Number\(value\.grade\)/);
  assert.match(shared, /0 到 100/);
  assert.match(source, /feedbackDoc: input\.feedbackDoc/);
  assert.match(dialog, /AssignmentDocEditor/);
  assert.match(dialog, /allowStrike=\{false\}/);
  assert.match(source, /assignmentDocHasText\(feedbackDoc\)/);
  assert.match(source, /emptyAssignmentDoc\(\)/);
  for (const file of [source, dialog, shared]) {
    assert.doesNotMatch(file, /feedback: input\.feedback/);
    assert.doesNotMatch(file, /20_000/);
  }
});

test('grading review dialog renders Tiptap content and links the original assignment version', async () => {
  const dialog = await readDialog();
  const types = await readFile(
    new URL('src/routes/admin/-course-types.ts', root),
    'utf8'
  );

  assert.match(dialog, /ReadonlyDoc/);
  assert.match(dialog, /contentDoc/);
  assert.match(dialog, /查看原作业/);
  assert.match(dialog, /assignmentVersionId/);
  assert.match(types, /assignmentVersionId: string \| null/);
  assert.match(types, /courseId: string \| null/);
  assert.match(types, /contentDoc: unknown/);
});

test('grading page supports review invalidation with a required reason', async () => {
  const source = await read();
  const dialog = await readDialog();

  assert.match(source, /invalidateMutation/);
  assert.match(source, /invalidationReason/);
  assert.match(source, /reason: input\.reason/);
  assert.match(dialog, /!invalidationReason\.trim\(\)/);
  assert.match(dialog, /已撤回/);
  assert.match(source, /批改已撤回/);
  assert.match(dialog, /review\.invalidatedAt/);
  assert.match(dialog, /review\.invalidationReason/);
  assert.match(dialog, /canReview && !invalidated/);
});

test('grading page is wired as a real Route with a pending default', async () => {
  const source = await read();

  assert.match(
    source,
    /export const Route = createFileRoute\('\/admin\/grading'\)/
  );
  assert.match(source, /validateSearch: searchSchema/);
  assert.match(source, /component: GradingPage/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
});

test('grading page never consumes an unscoped global assignment list', async () => {
  const source = await read();

  assert.match(source, /canReadSubmissions =/);
  for (const file of [source, await readDialog(), await readShared()]) {
    assert.doesNotMatch(file, /pageQuery\('\/api\/admin\/assignments'/);
    assert.doesNotMatch(file, /'\/api\/admin\/assignments'/);
    assert.doesNotMatch(file, /isTeacherScopeBlocked/);
    assert.doesNotMatch(file, /filterAdminAssignmentOptionsByCourse/);
    assert.doesNotMatch(file, /mergeAdminAssignmentOptions/);
    assert.doesNotMatch(file, /hasManagementRole/);
  }
});

test('grading queue item keeps course + assignment version facts for scope and original-version links', async () => {
  const source = await read();

  assert.match(source, /courseId: stringValue\('courseId'\)/);
  assert.match(
    source,
    /assignmentVersionId: stringValue\('assignmentVersionId'\)/
  );
  assert.match(source, /assignmentName: stringValue\('assignmentName'\)/);
  assert.match(source, /courseTitle: stringValue\('courseTitle'\)/);
});

test('grading page exposes submission attachments and administrator downloads', async () => {
  const source = await read();
  const dialog = await readDialog();
  const types = await readFile(
    new URL('src/routes/admin/-course-types.ts', root),
    'utf8'
  );

  assert.match(types, /export interface AdminSubmissionAttachment/);
  assert.match(types, /attachments: AdminSubmissionAttachment\[\]/);
  assert.match(types, /originalName/);
  assert.match(types, /sizeBytes/);
  assert.match(types, /normalizeAdminSubmissionAttachment/);
  assert.match(source, /submission-attachments\/\$\{encodeURIComponent/);
  assert.match(source, /download-token/);
  assert.match(dialog, /Download/);
  assert.match(dialog, /下载附件/);
  assert.match(dialog, /AdminErrorState/);
  assert.match(source, /attachmentDownloadMutation\.isPending/);
  assert.match(source, /attachmentDownloadMutation\.variables/);
  assert.match(source, /attachmentDownloadMutation\.reset\(\)/);
  assert.match(source, /window\.location\.assign/);
});
