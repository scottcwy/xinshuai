import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = () =>
  readFile(new URL('src/routes/admin/grading.tsx', root), 'utf8');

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

  // No mocks or fixtures
  assert.doesNotMatch(source, /mock|fixture|fake/i);
  // Not using old contract-only page
  assert.doesNotMatch(source, /AdminContractRoutePage/);
});

test('grading page fetches submissions with server pagination and status filter', async () => {
  const source = await read();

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
  assert.match(source, /'pending'/);
  assert.match(source, /'reviewed'/);
  assert.match(source, /'superseded'/);
  assert.match(source, /'late'/);
  assert.match(source, /setSubmissionsPage\(1\)/);
});

test('grading queue surfaces derived status and late badges', async () => {
  const source = await read();

  assert.match(source, /statusBadge/);
  assert.match(source, /待批改/);
  assert.match(source, /已批改/);
  assert.match(source, /已过期尝试/);
  assert.match(source, /迟交/);
  assert.match(source, /item\.isLate/);
});

test('grading page exposes all required states: loading, empty, error, 401, 403, 404', async () => {
  const source = await read();

  // Loading skeletons
  assert.match(source, /Skeleton/);
  // Empty states
  assert.match(source, /emptyText="该作业暂无学员提交。"/);
  assert.match(source, /该课程暂无可批改作业/);
  assert.match(source, /暂无可批改的课程/);
  // Error states
  assert.match(source, /AdminErrorState/);
  // 404/401/403 via AdminErrorState (handled internally)
  assert.match(source, /ApiError/);
  assert.match(source, /!canReadSubmissions/);
  assert.match(source, /title="无作业读取权限"/);
  assert.match(source, /title="无提交读取权限"/);
  assert.match(source, /title="无课程读取权限"/);
  assert.match(source, /status === 404|AdminErrorState/);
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

  assert.match(source, /AdminConflictState/);
  assert.match(source, /onReload=\{onReload\}/);
  assert.match(source, /reloadAfterConflict/);
  assert.match(source, /mutation\.reset\(\)/);
  assert.match(source, /void reviewsQuery\.refetch\(\)/);
});

test('grading page paginates review history instead of truncating at one page', async () => {
  const source = await read();

  assert.match(source, /reviewsPage/);
  assert.match(
    source,
    /queryKey: \['admin-reviews', activeSubmission\?\.id, reviewsPage\]/
  );
  assert.match(source, /page: reviewsPage, pageSize: PAGE_SIZE/);
  assert.match(source, /setReviewsPage\(1\)/);
  assert.match(source, /批改历史第/);
});

test('grading review form uses frozen review body shape with rich-text feedback', async () => {
  const source = await read();

  assert.match(source, /reviewSchema/);
  assert.match(source, /grade: input\.grade/);
  assert.match(source, /grade: z/);
  assert.match(source, /Number\(value\.grade\)/);
  assert.match(source, /0 到 100/);
  // Feedback is a restricted Tiptap doc; server mirrors plain text
  assert.match(source, /feedbackDoc: input\.feedbackDoc/);
  assert.match(source, /AssignmentDocEditor/);
  assert.match(source, /allowStrike=\{false\}/);
  assert.match(source, /assignmentDocHasText\(feedbackDoc\)/);
  assert.match(source, /emptyAssignmentDoc\(\)/);
  // Legacy plain-text body must be gone
  assert.doesNotMatch(source, /feedback: input\.feedback/);
  assert.doesNotMatch(source, /20_000/);
});

test('grading page supports review invalidation with a required reason', async () => {
  const source = await read();

  assert.match(source, /invalidateMutation/);
  assert.match(source, /invalidationReason/);
  assert.match(source, /reason: input\.reason/);
  assert.match(source, /!invalidationReason\.trim\(\)/);
  assert.match(source, /已撤回/);
  assert.match(source, /批改已撤回/);
  assert.match(source, /review\.invalidatedAt/);
  assert.match(source, /review\.invalidationReason/);
  // Withdraw button only for reviewers on active reviews
  assert.match(source, /canReview && !invalidated/);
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
  assert.doesNotMatch(source, /pageQuery\('\/api\/admin\/assignments'/);
  assert.doesNotMatch(source, /'\/api\/admin\/assignments'/);
  assert.doesNotMatch(source, /isTeacherScopeBlocked/);
  assert.doesNotMatch(source, /courseStructureQueries/);
  assert.doesNotMatch(source, /filterAdminAssignmentOptionsByCourse/);
  assert.doesNotMatch(source, /mergeAdminAssignmentOptions/);
  assert.doesNotMatch(source, /hasManagementRole/);
});

test('grading selectors consume every page from the frozen course-scoped lists', async () => {
  const source = await read();

  assert.match(
    source,
    /import \{[\s\S]*fetchAllPages[\s\S]*\} from ['"]@\/lib\/api-client['"]/
  );
  assert.match(source, /fetchAllPages\(/g);
  assert.match(source, /pageQuery\('\/api\/admin\/courses'/);
  assert.match(source, /normalizeAdminCourseAssignment/);
  assert.match(source, /coursesQuery\.data\?\.items/);
  assert.match(source, /id="grading-course-select"/);
  assert.match(source, /id="grading-assignment-select"/);
  assert.match(source, /selectedCourseId/);
});

test('grading page exposes submission attachments and administrator downloads', async () => {
  const source = await read();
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
  assert.match(source, /Download/);
  assert.match(source, /下载附件/);
  assert.match(source, /AdminErrorState/);
  assert.match(source, /attachmentDownloadMutation\.isPending/);
  assert.match(source, /attachmentDownloadMutation\.variables/);
  assert.match(source, /attachmentDownloadMutation\.reset\(\)/);
  assert.match(source, /window\.location\.assign/);
});
