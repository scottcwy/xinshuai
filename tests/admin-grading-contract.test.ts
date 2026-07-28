import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path = 'src/routes/admin/grading.tsx') =>
  readFile(new URL(path, root), 'utf8');
const readSelector = () =>
  read('src/routes/admin/-grading-assignment-selector.tsx');
const readDialog = () => read('src/routes/admin/-grading-review-dialog.tsx');
const readShared = () => read('src/routes/admin/-grading-shared.tsx');

test('grading page uses only the frozen admin endpoints', async () => {
  const source = await read();

  // GET /api/admin/courses + course-scoped assignments (selector)
  assert.match(source, /fetchAllPages/);
  assert.match(source, /pageQuery\('\/api\/admin\/courses'/);
  assert.match(
    source,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(selectedCourseId!\)\}\/assignments/
  );

  // GET /api/admin/assignments/:assignmentId/submissions
  assert.match(
    source,
    /\/api\/admin\/assignments\/\$\{encodeURIComponent\(selectedAssignmentId!\)\}\/submissions/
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
  for (const file of [
    source,
    await readSelector(),
    await readDialog(),
    await readShared(),
  ]) {
    assert.doesNotMatch(file, /mock|fixture|fake/i);
    // Not using old contract-only page
    assert.doesNotMatch(file, /AdminContractRoutePage/);
  }
});

test('grading page fetches submissions with server pagination and status filter', async () => {
  const source = await read();
  const shared = await readShared();

  assert.match(
    source,
    /'admin-submissions',\s*selectedAssignmentId,\s*statusFilter,\s*submissionsPage/
  );
  assert.match(source, /page: submissionsPage/);
  assert.match(source, /pageSize: PAGE_SIZE/);
  assert.match(source, /placeholderData: keepPreviousData/);
  // Derived grading queue opt-in via ?status=…
  assert.match(source, /status=\$\{statusFilter\}/);
  assert.match(source, /statusFilter === 'all'/);
  assert.match(source, /STATUS_FILTERS/);
  assert.match(shared, /'pending'/);
  assert.match(shared, /'reviewed'/);
  assert.match(shared, /'superseded'/);
  assert.match(shared, /'late'/);
  assert.match(source, /setSubmissionsPage\(1\)/);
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

test('grading page exposes all required states: loading, empty, error, 401, 403, 404', async () => {
  const source = await read();
  const selector = await readSelector();
  const shared = await readShared();

  // Loading skeletons
  assert.match(selector, /Skeleton/);
  // Empty states
  assert.match(source, /emptyText="该作业暂无学员提交。"/);
  assert.match(selector, /该课程暂无可批改作业/);
  assert.match(selector, /暂无可批改的课程/);
  // Error states
  assert.match(selector, /AdminErrorState/);
  // 404/401/403 via AdminErrorState (handled internally)
  assert.match(shared, /ApiError/);
  assert.match(selector, /!canReadSubmissions/);
  assert.match(selector, /title="无作业读取权限"/);
  assert.match(selector, /title="无提交读取权限"/);
  assert.match(selector, /title="无课程读取权限"/);
  assert.match(selector, /status === 404|AdminErrorState/);
});

test('grading review form retains values on failure and disables duplicate submission', async () => {
  const source = await read();

  // Form reset on success only
  assert.match(source, /reviewForm\.reset\(\)/);
  // Does NOT reset on error
  assert.doesNotMatch(source, /onError:\s*\(\)\s*=>\s*reviewForm\.reset/);
  // Duplicate submission disabled
  assert.match(source, /disabled=\{reviewMutation\.isPending\}/);
  // Retry with previous variables
  assert.match(source, /if \(reviewMutation\.variables\)/);
  assert.match(source, /reviewMutation\.mutate\(reviewMutation\.variables\)/);
});

test('grading review submission appends reviews and invalidates affected queries', async () => {
  const source = await read();

  // Invalidates reviews query for the active submission
  assert.match(source, /queryKey: \['admin-reviews', activeSubmission\?\.id\]/);
  // Also invalidates submissions (to reflect latest review status)
  assert.match(source, /'admin-submissions'/);
  // New review appended (not replacing) via invalidate
  assert.match(source, /批改已提交/);
});

test('grading page handles 409 conflict with reload support', async () => {
  const source = await read();
  const shared = await readShared();

  assert.match(shared, /AdminConflictState/);
  assert.match(shared, /onReload=\{onReload\}/);
  assert.match(source, /reloadAfterConflict/);
  assert.match(source, /mutation\.reset\(\)/);
  assert.match(source, /void reviewsQuery\.refetch\(\)/);
});

test('grading page paginates review history instead of truncating at one page', async () => {
  const source = await read();
  const dialog = await readDialog();

  assert.match(source, /reviewsPage/);
  assert.match(
    source,
    /queryKey: \['admin-reviews', activeSubmission\?\.id, reviewsPage\]/
  );
  assert.match(source, /page: reviewsPage, pageSize: PAGE_SIZE/);
  assert.match(source, /setReviewsPage\(1\)/);
  assert.match(dialog, /批改历史第/);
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
  // Feedback is a restricted Tiptap doc; server mirrors plain text
  assert.match(source, /feedbackDoc: input\.feedbackDoc/);
  assert.match(dialog, /AssignmentDocEditor/);
  assert.match(dialog, /allowStrike=\{false\}/);
  assert.match(source, /assignmentDocHasText\(feedbackDoc\)/);
  assert.match(source, /emptyAssignmentDoc\(\)/);
  // Legacy plain-text body must be gone
  for (const file of [source, dialog, shared]) {
    assert.doesNotMatch(file, /feedback: input\.feedback/);
    assert.doesNotMatch(file, /20_000/);
  }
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
  // Withdraw button only for reviewers on active reviews
  assert.match(dialog, /canReview && !invalidated/);
});

test('grading page is wired as a real Route (not contract placeholder)', async () => {
  const source = await read();

  assert.match(
    source,
    /export const Route = createFileRoute\('\/admin\/grading'\)/
  );
  assert.match(source, /component: GradingPage/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
  assert.doesNotMatch(source, /AdminContractPage/);
});

test('grading never consumes an unscoped global assignment list', async () => {
  const source = await read();

  assert.match(source, /canReadSubmissions =/);
  assert.match(source, /canReadCourses =/);
  assert.match(source, /canReadAssignments =/);
  // Teachers and admins share the same course-scoped path
  for (const file of [
    source,
    await readSelector(),
    await readDialog(),
    await readShared(),
  ]) {
    assert.doesNotMatch(file, /pageQuery\('\/api\/admin\/assignments'/);
    assert.doesNotMatch(file, /'\/api\/admin\/assignments'/);
    assert.doesNotMatch(file, /isTeacherScopeBlocked/);
    assert.doesNotMatch(file, /courseStructureQueries/);
    assert.doesNotMatch(file, /filterAdminAssignmentOptionsByCourse/);
    assert.doesNotMatch(file, /mergeAdminAssignmentOptions/);
    assert.doesNotMatch(file, /hasManagementRole/);
  }
});

test('grading selectors consume every page from the frozen course-scoped lists', async () => {
  const source = await read();
  const selector = await readSelector();

  assert.match(
    source,
    /import \{[\s\S]*fetchAllPages[\s\S]*\} from ['"]@\/lib\/api-client['"]/
  );
  assert.match(source, /fetchAllPages\(/g);
  assert.match(source, /pageQuery\('\/api\/admin\/courses'/);
  assert.match(source, /normalizeAdminCourseAssignment/);
  assert.match(source, /coursesQuery\.data\?\.items/);
  assert.match(selector, /id="grading-course-select"/);
  assert.match(selector, /id="grading-assignment-select"/);
  assert.match(source, /selectedCourseId/);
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
