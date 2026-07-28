import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = process.cwd();
const routesRoot = join(root, 'src/routes/api/admin');

function read(path) {
  return readFileSync(path, 'utf8');
}

test('unscoped assignment collection route does not exist', () => {
  assert.equal(
    existsSync(join(routesRoot, 'assignments.ts')),
    false,
    'assignment collections must be accessed through a course-scoped route'
  );
});

test('course-scoped assignment collection route enforces assignment permissions', () => {
  const source = read(join(routesRoot, 'courses/$courseId/assignments.ts'));
  assert.match(
    source,
    /createFileRoute\(\s*'\/api\/admin\/courses\/\$courseId\/assignments'/
  );
  assert.match(source, /'assignments\.read'/);
  assert.match(source, /'assignments\.write'/);
  assert.match(source, /listCourseAssignments/);
  assert.match(source, /createAssignment/);
  assert.match(source, /requireSafeMutationOrigin/);
  assert.match(source, /handlers: \{ GET, POST \}/);
});

test('assignment detail route resolves owning course before authorization', () => {
  const source = read(join(routesRoot, 'assignments/$assignmentId.ts'));
  assert.match(
    source,
    /createFileRoute\('\/api\/admin\/assignments\/\$assignmentId'\)/
  );
  assert.match(source, /getAssignmentCourseId\(params\.assignmentId\)/);
  assert.match(source, /'assignments\.read'/);
  assert.match(source, /'assignments\.write'/);
  assert.match(source, /updateAssignment/);
  assert.match(source, /softDeleteAssignment/);
  assert.match(
    source,
    /expectedCurrentVersionId: body\.expectedCurrentVersionId/
  );
  assert.match(source, /handlers: \{ GET, PATCH, DELETE \}/);
});

test('version listing, publish and restore routes exist with write guards', () => {
  const versions = read(
    join(routesRoot, 'assignments/$assignmentId/versions.ts')
  );
  assert.match(
    versions,
    /createFileRoute\(\s*'\/api\/admin\/assignments\/\$assignmentId\/versions'/
  );
  assert.match(versions, /'assignments\.read'/);
  assert.match(versions, /listAssignmentVersions/);

  const publish = read(
    join(routesRoot, 'assignments/$assignmentId/publish.ts')
  );
  assert.match(
    publish,
    /createFileRoute\(\s*'\/api\/admin\/assignments\/\$assignmentId\/publish'/
  );
  assert.match(publish, /'assignments\.write'/);
  assert.match(publish, /publishAssignment/);
  assert.match(publish, /requireSafeMutationOrigin/);
  assert.match(publish, /expectedCurrentVersionId/);

  const restore = read(
    join(routesRoot, 'assignments/$assignmentId/versions/$versionId/restore.ts')
  );
  assert.match(
    restore,
    /createFileRoute\(\s*'\/api\/admin\/assignments\/\$assignmentId\/versions\/\$versionId\/restore'/
  );
  assert.match(restore, /'assignments\.write'/);
  assert.match(restore, /restoreAssignmentVersion/);
  assert.match(restore, /requireSafeMutationOrigin/);
});

test('lesson binding route replaces bindings within the owning course', () => {
  const source = read(join(routesRoot, 'lessons/$lessonId/assignments.ts'));
  assert.match(
    source,
    /createFileRoute\(\s*'\/api\/admin\/lessons\/\$lessonId\/assignments'/
  );
  assert.match(source, /getLessonCourseId\(params\.lessonId\)/);
  assert.match(source, /'assignments\.write'/);
  assert.match(source, /updateLessonAssignments/);
  assert.match(source, /Array\.isArray\(body\.assignmentIds\)/);
  assert.match(source, /handlers: \{ GET, PUT \}/);
});

test('review invalidation route derives admin flag from RBAC roles', () => {
  const source = read(
    join(routesRoot, 'submission-reviews/$reviewId/invalidate.ts')
  );
  assert.match(
    source,
    /createFileRoute\(\s*'\/api\/admin\/submission-reviews\/\$reviewId\/invalidate'/
  );
  assert.match(source, /getSubmissionReviewCourseId\(params\.reviewId\)/);
  assert.match(source, /'submissions\.review'/);
  assert.match(source, /getUserRoles/);
  assert.match(source, /ROLES\.ADMIN/);
  assert.match(source, /invalidateSubmissionReview/);
  assert.match(source, /reason: body\.reason/);
  assert.match(source, /requireSafeMutationOrigin/);
});

test('grading queue filter is an opt-in branch on the submissions route', () => {
  const source = read(
    join(routesRoot, 'assignments/$assignmentId/submissions.ts')
  );
  assert.match(source, /listAssignmentSubmissionsForGrading/);
  assert.match(source, /searchParams\.get\('status'\)/);
  // Backward compatible: without ?status the legacy list keeps serving.
  assert.match(source, /listSubmissionsForAdmin/);
});

test('review creation route forwards rich feedback and keeps text fallback', () => {
  const source = read(join(routesRoot, 'submissions/$submissionId/reviews.ts'));
  assert.match(source, /feedbackDoc: body\.feedbackDoc/);
  assert.match(
    source,
    /typeof body\.feedback !== 'string' && body\.feedbackDoc === undefined/
  );
});

test('learner review listing exposes rich feedback without admin invalidation fields', () => {
  const source = read(join(root, 'src/modules/submissions/service.ts'));
  const adminStart = source.indexOf(
    'export async function listSubmissionReviews(input'
  );
  const learnerStart = source.indexOf(
    'export async function listSubmissionReviewsForLearner'
  );
  assert.ok(adminStart >= 0 && learnerStart > adminStart);
  const adminSegment = source.slice(adminStart, learnerStart);
  const learnerSegment = source.slice(learnerStart);
  assert.match(adminSegment, /feedbackDoc: submissionReview\.feedbackDoc/);
  assert.match(adminSegment, /invalidatedBy: submissionReview\.invalidatedBy/);
  assert.match(
    adminSegment,
    /invalidationReason: submissionReview\.invalidationReason/
  );
  assert.match(learnerSegment, /feedbackDoc: submissionReview\.feedbackDoc/);
  assert.ok(
    !/invalidatedBy: submissionReview\.invalidatedBy/.test(learnerSegment)
  );
});

test('learner review listing hides invalidated reviews (spec §7)', () => {
  const source = read(join(root, 'src/modules/submissions/service.ts'));
  const learnerStart = source.indexOf(
    'export async function listSubmissionReviewsForLearner'
  );
  const learnerEnd = source.indexOf(
    'export async function createSubmissionReview',
    learnerStart
  );
  assert.ok(learnerStart >= 0 && learnerEnd > learnerStart);
  const section = source.slice(learnerStart, learnerEnd);
  assert.match(section, /isNull\(submissionReview\.invalidatedAt\)/);
});
