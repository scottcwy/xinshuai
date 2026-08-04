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
  assert.match(
    submissions,
    /publishedVersionId: match\.binding\.assignmentVersionId/
  );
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
  assert.match(
    service,
    /typeof input\.expectedAssignmentVersionId !== 'string'/
  );
  assert.match(workspace, /expectedAssignmentVersionId: assignment\.versionId/);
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
