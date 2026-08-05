import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('learner lesson and assignment projections expose published M:N version facts', async () => {
  const [learning, submissions] = await Promise.all([
    read('src/modules/learning/service.ts'),
    read('src/modules/submissions/service.ts'),
  ]);

  assert.match(learning, /assignments: context\.assignments/);
  assert.match(learning, /assignmentVersion\.contentDoc/);
  assert.match(submissions, /publishedVersionId: binding\.assignmentVersionId/);
  assert.match(submissions, /loadPublishedAssignmentContext/);
  assert.match(submissions, /currentAccessPolicy/);
  assert.match(submissions, /isCurrentCourseVersion/);
  assert.match(submissions, /contentDoc/);
  assert.match(submissions, /assignmentVersionAttachment/);
  assert.match(submissions, /attachments/);
});

test('learner submission requires and forwards the expected assignment version', async () => {
  const [route, service, workspace] = await Promise.all([
    read('src/routes/api/me/assignments/$assignmentId/submissions.ts'),
    read('src/modules/submissions/service.ts'),
    read('src/components/learner/assignment-workspace.tsx'),
  ]);

  assert.match(route, /typeof body\.expectedAssignmentVersionId !== 'string'/);
  assert.match(
    route,
    /expectedAssignmentVersionId: body\.expectedAssignmentVersionId/
  );
  assert.match(route, /body\.courseVersionId !== undefined/);
  assert.match(route, /typeof body\.courseVersionId !== 'string'/);
  assert.match(route, /body\.lessonId !== undefined/);
  assert.match(route, /typeof body\.lessonId !== 'string'/);
  assert.match(route, /courseVersionId:\s*body\.courseVersionId/);
  assert.match(route, /lessonId:\s*body\.lessonId/);
  assert.match(
    service,
    /typeof input\.expectedAssignmentVersionId !== 'string'/
  );
  assert.match(workspace, /expectedAssignmentVersionId: assignment\.versionId/);
  assert.match(workspace, /courseVersionId,/);
  assert.match(workspace, /lessonId,/);
  assert.match(workspace, /ASSIGNMENT_VERSION_CHANGED/);
});

test('learner assignment attachments use short-lived owner-scoped access', async () => {
  const [route, service] = await Promise.all([
    read(
      'src/routes/api/me/assignment-version-attachments/$attachmentId/access.ts'
    ),
    read('src/modules/media/download-service.ts'),
  ]);

  assert.match(route, /requireActiveSessionUser/);
  assert.match(route, /issueLearnerAssignmentAttachmentAccess/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(service, /assignmentVersionAttachment/);
  assert.match(service, /loadPublishedCourseSnapshot/);
  assert.match(service, /hasActiveCourseAccess/);
  assert.match(service, /submission\.assignmentVersionId/);
  assert.match(service, /eq\(submission\.userId, userId\)/);
  assert.match(service, /createR2SignedGetUrl/);
  assert.match(
    route,
    /if \(code === 'INTERNAL_ERROR'\) return respErr\(code\)/
  );
});

test('learner review projection and UI preserve rich feedback with text fallback', async () => {
  const [service, workspace, renderer] = await Promise.all([
    read('src/modules/submissions/service.ts'),
    read('src/components/learner/assignment-workspace.tsx'),
    read('src/components/learner/restricted-doc.tsx'),
  ]);
  const learnerStart = service.indexOf(
    'export async function listSubmissionReviewsForLearner'
  );
  const learnerEnd = service.indexOf(
    'export async function createSubmissionReview',
    learnerStart
  );
  const learnerSection = service.slice(learnerStart, learnerEnd);

  assert.match(learnerSection, /feedbackDoc: submissionReview\.feedbackDoc/);
  assert.match(learnerSection, /isNull\(submissionReview\.invalidatedAt\)/);
  assert.match(workspace, /review\.feedbackDoc/);
  assert.match(workspace, /RestrictedDoc/);
  assert.match(renderer, /sanitizeAssignmentDoc/);
  assert.doesNotMatch(renderer, /dangerouslySetInnerHTML/);
});

test('learner lesson page renders every ordered assignment independently', async () => {
  const [types, route, outline] = await Promise.all([
    read('src/lib/learner-academy.ts'),
    read('src/routes/learn/courses/$courseId/lessons/$lessonId.tsx'),
    read('src/components/learner/course-outline.tsx'),
  ]);

  assert.match(types, /assignments: LearnerAssignment\[\]/);
  // 冻结 Spec：锁定章课时仅返回标题，assignmentIds 变为可选；目录用空数组兜底渲染。
  assert.match(types, /assignmentIds\?: string\[\]/);
  assert.match(route, /lesson\.assignments\.map/);
  assert.match(outline, /\(lesson\.assignmentIds \?\? \[\]\)\.length/);
  assert.doesNotMatch(route, /lesson\.assignment\.id/);
});

test('active learner course page exposes the same published assignment projection', async () => {
  const [
    route,
    lifecycle,
    learning,
    submissions,
    lessonRoute,
    assignmentRoute,
    assignmentApiRoute,
    submissionRoute,
    workspace,
  ] = await Promise.all([
    read('src/routes/learn/courses/$courseId/index.tsx'),
    read('src/modules/courses/lifecycle-service.ts'),
    read('src/modules/learning/service.ts'),
    read('src/modules/submissions/service.ts'),
    read('src/routes/learn/courses/$courseId/lessons/$lessonId.tsx'),
    read('src/routes/learn/assignments/$assignmentId.tsx'),
    read('src/routes/api/me/assignments/$assignmentId.ts'),
    read('src/routes/api/me/assignments/$assignmentId/submissions.ts'),
    read('src/components/learner/assignment-workspace.tsx'),
  ]);

  assert.match(
    route,
    /queryKey: \[\s*'learner-course-assignments',\s*courseId,\s*historical \? 'historical' : 'available',\s*loadedCourseVersionId \?\? 'pending',\s*\]/s
  );
  assert.doesNotMatch(
    route,
    /queryKey: \['learner-course-assignments', courseId\]/
  );
  assert.match(
    route,
    /enabled:\s*Boolean\(\s*summary && loadedCourseVersionId && !detailQuery\.isFetching\s*\)/s
  );
  assert.match(route, /assignments\?courseVersionId=/);
  assert.match(route, /item\.assignment\.versionId/);
  assert.match(
    route,
    /href=\{`\/learn\/assignments\/\$\{item\.assignment\.id\}\?courseVersionId=\$\{encodeURIComponent\(item\.courseVersionId\)\}&lessonId=\$\{encodeURIComponent\(item\.lessonId\)\}`\}/
  );
  assert.match(route, /refetchOnMount: 'always'/);
  assert.match(lessonRoute, /refetchOnMount: 'always'/);
  assert.match(lessonRoute, /lessons\/\$\{lessonId\}\?courseVersionId=/);
  assert.match(
    lessonRoute,
    /learn\/assignments\/\$\{assignment\.id\}\?courseVersionId=/
  );
  assert.match(assignmentRoute, /refetchOnMount: 'always'/);
  assert.match(assignmentRoute, /requestedCourseVersionId/);
  assert.match(assignmentRoute, /requestedLessonId/);
  assert.match(assignmentRoute, /requestedLessonId \?\? 'canonical'/);
  assert.match(
    assignmentRoute,
    /assignments\/\$\{assignmentId\}.*courseVersionId=/s
  );
  assert.match(
    assignmentRoute,
    /learn\/courses\/\$\{assignmentQuery\.data\.courseId\}\?courseVersionId=/
  );
  assert.match(lifecycle, /export async function findPublishedAssignment/);
  assert.match(lifecycle, /validatePublishedSnapshotReferences/);
  assert.match(
    lifecycle,
    /existing\.assignmentVersionId !== binding\.assignmentVersionId/
  );
  assert.match(lifecycle, /existing\.availableFrom !== binding\.availableFrom/);
  assert.match(lifecycle, /existing\.dueAt !== binding\.dueAt/);
  assert.match(lifecycle, /existing\.maxAttempts !== binding\.maxAttempts/);
  assert.match(learning, /findPublishedAssignmentInSnapshot/);
  assert.match(submissions, /loadPublishedAssignmentContext/);
  assert.match(submissions, /resolveLearnerAssignmentContext/);
  assert.match(submissions, /currentAccessPolicy/);
  assert.match(submissions, /isCurrentCourseVersion/);
  assert.match(submissions, /let visibleRows = rows/);
  assert.match(submissions, /visibleRows = visibleRows\.filter/);
  assert.match(assignmentApiRoute, /searchParams\.get\('lessonId'\)/);
  assert.match(assignmentApiRoute, /lessonId,/);
  assert.match(submissionRoute, /courseVersionId:\s*body\.courseVersionId/);
  assert.match(submissionRoute, /lessonId:\s*body\.lessonId/);
  assert.match(workspace, /courseVersionId,/);
  assert.match(workspace, /lessonId,/);
  assert.match(
    assignmentRoute,
    /!assignmentQuery\.data\.isCurrentCourseVersion/
  );
});

test('snapshot corruption keeps its HTTP error contract', async () => {
  const [responses, submissions] = await Promise.all([
    read('src/lib/resp.ts'),
    read('src/modules/submissions/service.ts'),
  ]);

  assert.match(responses, /COURSE_SNAPSHOT_INVALID:\s*500/);
  assert.doesNotMatch(
    submissions,
    /COURSE_SNAPSHOT_INVALID[\s\S]{0,200}ASSIGNMENT_COURSE_CONFLICT/
  );
});
