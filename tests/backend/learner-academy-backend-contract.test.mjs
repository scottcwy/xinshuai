import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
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

test('learner course access grants accept only an optional whitelisted courseId', async () => {
  const policy = await import('../../src/modules/course-access/policy.ts');

  assert.equal(policy.assertCourseAccessGrantCourseId(undefined), undefined);
  assert.equal(
    policy.assertCourseAccessGrantCourseId('course-123'),
    'course-123'
  );
  for (const invalid of [
    '',
    ' course-123',
    'course/123',
    'course?userId=other',
  ]) {
    assert.throws(
      () => policy.assertCourseAccessGrantCourseId(invalid),
      (error) => error?.code === 'COURSE_ACCESS_GRANT_INVALID'
    );
  }

  const route = await read('src/routes/api/me/course-access-grants.ts');
  const service = await read('src/modules/course-access/lifecycle-service.ts');
  const learnerList = service.slice(
    service.indexOf('export async function listMyCourseAccessGrants'),
    service.indexOf('export async function revokeCourseAccessGrant')
  );

  assert.match(route, /searchParams\.getAll\(['"]courseId['"]\)/);
  assert.match(route, /assertCourseAccessGrantCourseId/);
  assert.match(route, /userId: current\.user\.id/);
  assert.match(route, /courseId/);
  assert.match(learnerList, /eq\(courseAccessGrant\.userId, input\.userId\)/);
  assert.match(
    learnerList,
    /eq\(courseAccessGrant\.courseId, input\.courseId\)/
  );
  assert.match(
    learnerList,
    /orderBy\(desc\(courseAccessGrant\.createdAt\), desc\(courseAccessGrant\.id\)\)/
  );
});

test('submission attachment limits reject duplicates and enforce 5 files and 200 MB', async () => {
  const policy = await import('../../src/modules/submissions/policy.ts');
  const MB = 1024 * 1024;
  const assets = (sizes) =>
    sizes.map((sizeBytes, index) => ({ id: `asset-${index + 1}`, sizeBytes }));

  assert.doesNotThrow(() =>
    policy.assertSubmissionAttachmentLimits(
      ['asset-1', 'asset-2', 'asset-3', 'asset-4', 'asset-5'],
      assets([40 * MB, 40 * MB, 40 * MB, 40 * MB, 40 * MB])
    )
  );
  assert.throws(
    () =>
      policy.assertSubmissionAttachmentLimits(
        ['asset-1', 'asset-1'],
        [{ id: 'asset-1', sizeBytes: 1 }]
      ),
    (error) =>
      error?.code === 'SUBMISSION_ATTACHMENT_INVALID' &&
      /\u91cd\u590d/.test(error.message)
  );
  assert.throws(
    () =>
      policy.assertSubmissionAttachmentLimits(
        ['asset-1', 'asset-2', 'asset-3', 'asset-4', 'asset-5', 'asset-6'],
        assets([1, 1, 1, 1, 1, 1])
      ),
    (error) =>
      error?.code === 'SUBMISSION_ATTACHMENT_INVALID' && /5/.test(error.message)
  );
  assert.throws(
    () =>
      policy.assertSubmissionAttachmentLimits(
        ['asset-1', 'asset-2'],
        assets([100 * MB, 100 * MB + 1])
      ),
    (error) =>
      error?.code === 'SUBMISSION_ATTACHMENT_INVALID' &&
      /200 MB/.test(error.message)
  );
});

test('submission attachment business validation runs after asset checks and before insert', async () => {
  const service = await read('src/modules/submissions/service.ts');
  const start = service.indexOf('export async function createSubmission');
  const end = service.indexOf(
    'export async function listSubmissionsForLearner',
    start
  );
  const section = service.slice(start, end);
  const assetQuery = section.indexOf('.from(mediaAsset)');
  const mediaReferences = section.indexOf('assertMediaReferences({');
  const ownershipCheck = section.indexOf('asset.ownerUserId');
  const prefixCheck = section.indexOf('assignment-media/${input.userId}');
  const submissionInsert = section.indexOf('tx.insert(submission)');

  assert.ok(assetQuery >= 0, 'media assets must be queried in the transaction');
  assert.ok(
    mediaReferences > assetQuery,
    'reference/type/limit validation must follow the asset query'
  );
  assert.ok(
    ownershipCheck > mediaReferences,
    'ownership must be checked after reference validation'
  );
  assert.ok(
    prefixCheck > mediaReferences,
    'server-generated key prefixes must be enforced after reference validation'
  );
  assert.ok(
    submissionInsert > prefixCheck,
    'submission insert must happen only after media checks pass'
  );
  assert.doesNotMatch(section, /SUBMISSION_ATTACHMENT_NOT_OWNED/);
  assert.ok(
    service.includes(String.raw`submission_attachment\.asset_id`),
    'SQLite attachment uniqueness errors must map to attachment invalid'
  );
});

test('learner review history route is owner-scoped, paginated, and minimally projected', async () => {
  const path = 'src/routes/api/me/submissions/$submissionId/reviews.ts';
  assert.equal(await exists(path), true, `${path} must exist`);
  const route = await read(path);
  const service = await read('src/modules/submissions/service.ts');

  assert.match(route, /requireActiveSessionUser/);
  assert.match(route, /parsePageParams/);
  assert.match(route, /listSubmissionReviewsForLearner/);
  assert.match(route, /userId: current\.user\.id/);
  assert.match(route, /respPage/);
  assert.doesNotMatch(
    route,
    /requirePermission|requireCoursePermission|\/api\/admin/
  );

  const start = service.indexOf(
    'export async function listSubmissionReviewsForLearner'
  );
  const end = service.indexOf(
    'export async function createSubmissionReview',
    start
  );
  const section = service.slice(start, end);
  assert.ok(start >= 0, 'learner review service must exist');
  assert.match(section, /eq\(submission\.userId, input\.userId\)/);
  assert.match(section, /assertLearnerSubmissionReadAccess/);
  assert.match(
    section,
    /orderBy\(desc\(submissionReview\.createdAt\), desc\(submissionReview\.id\)\)/
  );
  for (const field of [
    'id',
    'submissionId',
    'reviewerId',
    'reviewerName',
    'grade',
    'feedback',
    'createdAt',
    'invalidatedAt',
  ]) {
    assert.match(section, new RegExp(`${field}:`));
  }
  assert.doesNotMatch(section, /user\.email|role|permission/);
});

test('learner assignment metadata routes are owner-scoped and historical-safe', async () => {
  const service = await read('src/modules/submissions/service.ts');
  const detailPath = 'src/routes/api/me/assignments/$assignmentId.ts';
  const coursePath = 'src/routes/api/me/courses/$courseId/assignments.ts';

  assert.equal(await exists(detailPath), true, `${detailPath} must exist`);
  assert.equal(await exists(coursePath), true, `${coursePath} must exist`);

  const detailRoute = await read(detailPath);
  const courseRoute = await read(coursePath);
  assert.match(service, /getLearnerAssignmentSummary/);
  assert.match(service, /listLearnerCourseAssignments/);
  assert.match(service, /eq\(submission\.userId, input\.userId\)/);
  assert.match(
    service,
    /inArray\(submission\.assignmentId, courseAssignmentIds\)/
  );
  assert.match(
    service,
    /accessState: hasActiveAccess \? 'available' : 'historical'/
  );
  assert.match(detailRoute, /requireActiveSessionUser/);
  assert.match(detailRoute, /getLearnerAssignmentSummary/);
  assert.match(courseRoute, /requireActiveSessionUser/);
  assert.match(courseRoute, /listLearnerCourseAssignments/);
});

test('real request logging redacts every playback manifest token', async () => {
  const logging = await import('../../src/lib/request-log.ts');
  const token = 'secret.payload-signature';

  assert.equal(
    logging.normalizeRequestPathForLog(
      `https://example.com/api/me/playback/${token}/manifest.m3u8?x=1`
    ),
    '/api/me/playback/[REDACTED]/manifest.m3u8'
  );
  assert.equal(
    logging.normalizeRequestPathForLog(
      `https://example.com/api/admin/media-playback/${token}/manifest.m3u8`
    ),
    '/api/admin/media-playback/[REDACTED]/manifest.m3u8'
  );
  assert.equal(
    logging.normalizeRequestPathForLog(
      `https://example.com/api/public/portfolio-playback/${token}/manifest.m3u8`
    ),
    '/api/public/portfolio-playback/[REDACTED]/manifest.m3u8'
  );

  const server = await read('src/server.ts');
  assert.match(server, /writeRequestAccessLog\(req\)/);
  assert.match(server, /request-log/);
  assert.doesNotMatch(server, /console\.(?:log|info|error)\([^\n]*req\.url/);
});

test('deployment contract marks external playback access-log redaction as blocking', async () => {
  const deployment = await read('docs/backend/DEPLOYMENT.md');
  assert.match(deployment, /\/api\/me\/playback\/\[REDACTED\]\/manifest\.m3u8/);
  assert.match(deployment, /Caddy|\u53cd\u5411\u4ee3\u7406|CDN/);
  assert.match(deployment, /\u5916\u90e8\u90e8\u7f72\u963b\u585e|BLOCKING/i);
  assert.match(deployment, /Cookie/);
});
