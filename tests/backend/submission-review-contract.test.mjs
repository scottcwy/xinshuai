import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

const read = (path) => readFile(new URL(path, root), 'utf8');

async function exists(path) {
  try {
    await access(new URL(path, root));
    return true;
  } catch {
    return false;
  }
}

test('submission schema keeps attempts, attachments, and reviews immutable', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /export const submission = table\(/);
    assert.match(schema, /export const submissionAttachment = table\(/);
    assert.match(schema, /export const submissionReview = table\(/);
    assert.match(schema, /uq_submission_assignment_user_attempt/);
    assert.match(schema, /idx_submission_assignment_user_submitted/);
    assert.match(schema, /idx_submission_attachment_submission/);
    assert.match(schema, /idx_submission_review_submission_created/);
    assert.doesNotMatch(schema, /submissionId:.*onDelete: ['"]cascade['"]/);
  }
});

test('submission policy rejects empty content and manual review for free courses', async () => {
  const policyExists = await exists('src/modules/submissions/policy.ts');
  assert.equal(policyExists, true, 'submission policy module must exist');
  if (!policyExists) return;

  const policy = await import('../../src/modules/submissions/policy.ts');
  assert.throws(
    () => policy.assertSubmissionContent(''),
    (error) => error.code === 'SUBMISSION_CONTENT_REQUIRED'
  );
  assert.doesNotThrow(() => policy.assertReviewAllowedForCourse('restricted'));
  assert.throws(
    () => policy.assertReviewAllowedForCourse('free'),
    (error) => error.code === 'FREE_COURSE_REVIEW_FORBIDDEN'
  );
  assert.equal(policy.nextAttemptNumber([]), 1);
  assert.equal(policy.nextAttemptNumber([1, 3, 2]), 4);
  assert.equal(
    policy.sanitizeSubmissionHtml('<script>alert(1)</script><p>ok</p>'),
    '<p>ok</p>'
  );
  assert.equal(
    policy.sanitizeSubmissionHtml(
      '<a href="javascript:alert(1)" onclick="alert(1)">x</a>'
    ),
    '<a>x</a>'
  );
  assert.throws(
    () => policy.assertReviewPayload({ grade: 101, feedback: 'bad' }),
    (error) => error.code === 'SUBMISSION_REVIEW_INVALID'
  );
});

test('submission service creates a submission and its attachments in one transaction', async () => {
  const serviceExists = await exists('src/modules/submissions/service.ts');
  assert.equal(serviceExists, true, 'submission service module must exist');
  if (!serviceExists) return;

  const service = await read('src/modules/submissions/service.ts');
  assert.match(service, /createSubmission/);
  assert.match(service, /db\(\)\.transaction/);
  assert.match(service, /submissionAttachment/);
  assert.match(service, /submission\.assignmentId/);
  assert.match(service, /submission\.userId/);
  assert.match(service, /SUBMISSION_STATE_CONFLICT|SUBMISSION_CREATE_FAILED/);
});

test('review creation is append-only, rejects free courses, and writes audit records atomically', async () => {
  const serviceExists = await exists('src/modules/submissions/service.ts');
  assert.equal(serviceExists, true, 'submission service module must exist');
  if (!serviceExists) return;

  const service = await read('src/modules/submissions/service.ts');
  assert.match(service, /createSubmissionReview/);
  assert.match(service, /submissionReview/);
  assert.match(service, /invalidatedAt/);
  assert.match(service, /assertReviewAllowedForCourse/);
  assert.match(service, /auditLog/);
  assert.match(service, /submission\.review/);
  assert.match(service, /db\(\)\.transaction/);
  assert.doesNotMatch(service, /update\(submissionReview\)/);
});

test('restricted new submissions resolve read-only access while historical learner reads keep reviews visible', async () => {
  const service = await read('src/modules/submissions/service.ts');
  const createStart = service.indexOf('export async function createSubmission');
  const learnerStart = service.indexOf(
    'export async function listSubmissionsForLearner'
  );
  const adminStart = service.indexOf(
    'export async function listSubmissionsForAdmin'
  );
  const createSection = service.slice(createStart, learnerStart);
  const learnerSection = service.slice(learnerStart, adminStart);

  const resolverStart = service.indexOf(
    'async function resolveLearnerAssignmentContext'
  );
  const resolverEnd = service.indexOf(
    'async function assertAssignmentLessonUnlocked'
  );
  const resolverSection = service.slice(resolverStart, resolverEnd);

  assert.match(createSection, /resolveLearnerAssignmentContext/);
  assert.match(resolverSection, /hasActiveCourseAccess/);
  assert.match(resolverSection, /hasActiveAccess/);
  assert.match(createSection, /COURSE_ACCESS_REQUIRED/);
  assert.match(learnerSection, /hasActiveCourseAccess/);
  assert.match(learnerSection, /assertLearnerSubmissionReadAccess/);
  assert.match(learnerSection, /hydrateSubmissions\(tx, rows\)/);
  assert.match(service, /isNull\(submissionReview\.invalidatedAt\)/);
  const policy = await read('src/modules/submissions/policy.ts');
  assert.match(policy, /COURSE_ACCESS_REQUIRED/);
});

test('learner submission lists require access unless the learner has history', async () => {
  const policy = await import('../../src/modules/submissions/policy.ts');
  assert.equal(typeof policy.assertLearnerSubmissionReadAccess, 'function');

  assert.doesNotThrow(() =>
    policy.assertLearnerSubmissionReadAccess('free', false, false)
  );
  assert.doesNotThrow(() =>
    policy.assertLearnerSubmissionReadAccess('restricted', true, false)
  );
  assert.doesNotThrow(() =>
    policy.assertLearnerSubmissionReadAccess('restricted', false, true)
  );
  assert.throws(
    () => policy.assertLearnerSubmissionReadAccess('restricted', false, false),
    (error) => error.code === 'COURSE_ACCESS_REQUIRED'
  );

  const service = await read('src/modules/submissions/service.ts');
  assert.match(service, /assertLearnerSubmissionReadAccess/);
});

test('submission routes expose the frozen me/admin paths and permission boundaries', async () => {
  const paths = [
    'src/routes/api/me/assignments/$assignmentId/submissions.ts',
    'src/routes/api/admin/assignments/$assignmentId/submissions.ts',
    'src/routes/api/admin/submissions/$submissionId/reviews.ts',
  ];
  for (const path of paths) {
    assert.equal(await exists(path), true, `${path} must exist`);
  }

  const [meRoute, adminSubmissionsRoute, reviewsRoute] = await Promise.all(
    paths.map(read)
  );
  assert.match(meRoute, /requireActiveSessionUser/);
  assert.match(meRoute, /POST|createSubmission/);
  assert.match(
    adminSubmissionsRoute,
    /requireCoursePermission|submissions\.read/
  );
  assert.match(reviewsRoute, /requireCoursePermission|submissions\.review/);
  assert.match(reviewsRoute, /POST/);
});

test('submission API contract documents immutable payloads and historical read semantics', async () => {
  const api = await read('docs/backend/API.md');
  assert.match(api, /contentHtml/);
  assert.match(api, /contentDoc/);
  assert.match(api, /expectedAssignmentVersionId/);
  // 客户端附件列表不再是安全真源；旧版附件参数显式 400，不静默丢弃
  assert.match(api, /attachmentAssetIds/);
  assert.match(api, /不会静默丢弃/);
  assert.match(api, /grade/);
  assert.match(api, /FREE_COURSE_REVIEW_FORBIDDEN/);
  assert.match(api, /资格结束或撤销后.*本人历史提交.*可读|历史.*反馈.*可读/);
  assert.match(
    api,
    /没有本人历史提交.*COURSE_ACCESS_REQUIRED|历史提交.*COURSE_ACCESS_REQUIRED/s
  );
});

test('tracked PostgreSQL migration contains the submission tables and constraints', async () => {
  const entries = await readdir(new URL('../../drizzle/', import.meta.url));
  const migrations = await Promise.all(
    entries
      .filter((entry) => entry.endsWith('.sql'))
      .map((entry) => read(`drizzle/${entry}`))
  );
  const migration = migrations.join('\n');
  assert.match(migration, /CREATE TABLE "submission"/);
  assert.match(migration, /CREATE TABLE "submission_attachment"/);
  assert.match(migration, /CREATE TABLE "submission_review"/);
  assert.match(migration, /uq_submission_assignment_user_attempt/);
  assert.match(migration, /idx_submission_review_submission_created/);
});
