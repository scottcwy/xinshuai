const BASE_URL = required('SMOKE_BASE_URL').replace(/\/$/, '');
const ORIGIN = new URL(BASE_URL).origin;
const MEDIA_SMOKE = process.env.INTEGRATION_MEDIA_SMOKE === 'true';
const TEACHER_ISOLATION_SMOKE =
  process.env.INTEGRATION_TEACHER_ISOLATION_SMOKE === 'true';

const FIXTURE = {
  freeCourseId:
    process.env.INTEGRATION_FREE_COURSE_ID ||
    '00000000-0000-4000-8000-000000000101',
  restrictedCourseId:
    process.env.INTEGRATION_RESTRICTED_COURSE_ID ||
    '00000000-0000-4000-8000-000000000102',
  restrictedChapterId:
    process.env.INTEGRATION_RESTRICTED_CHAPTER_ID ||
    '00000000-0000-4000-8000-000000000112',
  restrictedLessonId:
    process.env.INTEGRATION_LESSON_ID || '00000000-0000-4000-8000-000000000122',
  assignmentId:
    process.env.INTEGRATION_ASSIGNMENT_ID ||
    '00000000-0000-4000-8000-000000000131',
  pendingOrderId:
    process.env.INTEGRATION_PENDING_ORDER_ID ||
    '00000000-0000-4000-8000-000000000301',
  paidOrderId:
    process.env.INTEGRATION_PAID_ORDER_ID ||
    '00000000-0000-4000-8000-000000000302',
  submissionId:
    process.env.INTEGRATION_SUBMISSION_ID ||
    '00000000-0000-4000-8000-000000000401',
  mediaAssetId: process.env.INTEGRATION_MEDIA_ASSET_ID || '',
  videoAssetId: process.env.INTEGRATION_VIDEO_ASSET_ID || '',
  submissionAttachmentId:
    process.env.INTEGRATION_SUBMISSION_ATTACHMENT_ID || '',
  portfolioCaseId: process.env.INTEGRATION_PORTFOLIO_CASE_ID || '',
  teacherACourseId: process.env.INTEGRATION_TEACHER_A_COURSE_ID || '',
  teacherBCourseId: process.env.INTEGRATION_TEACHER_B_COURSE_ID || '',
  teacherASubmissionId: process.env.INTEGRATION_TEACHER_A_SUBMISSION_ID || '',
  teacherBSubmissionId: process.env.INTEGRATION_TEACHER_B_SUBMISSION_ID || '',
  teacherAMediaAssetId: process.env.INTEGRATION_TEACHER_A_MEDIA_ASSET_ID || '',
  teacherBMediaAssetId: process.env.INTEGRATION_TEACHER_B_MEDIA_ASSET_ID || '',
};

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(name + ' is required');
  }
  return value.trim();
}

function cookieHeader(response) {
  const values =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie') || ''];
  const cookies = values
    .map((value) => value.split(';', 1)[0].trim())
    .filter(Boolean);
  if (!cookies.length) throw new Error('login response did not set a Cookie');
  return cookies.join('; ');
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('accept', 'application/json');
  if (options.cookie) headers.set('cookie', options.cookie);
  if (options.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return fetch(BASE_URL + path, {
    ...options,
    headers,
    credentials: 'include',
  });
}

async function readBody(response) {
  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { text, json };
}

async function expectStatus(path, options, expected, label) {
  const response = await request(path, options);
  const body = await readBody(response);
  if (response.status !== expected) {
    const code =
      body.json && typeof body.json.code === 'string'
        ? ' code=' + body.json.code
        : '';
    throw new Error(
      label + ' expected HTTP ' + expected + ', got ' + response.status + code
    );
  }
  return { response, ...body };
}

async function expectEnvelope(path, options, expected, label) {
  const result = await expectStatus(path, options, expected, label);
  if (
    !result.json ||
    typeof result.json !== 'object' ||
    Array.isArray(result.json) ||
    !('code' in result.json) ||
    typeof result.json.message !== 'string' ||
    !('data' in result.json)
  ) {
    throw new Error(label + ' did not return the JSON envelope');
  }
  if (expected === 200) {
    if (result.json.code !== 0 || result.json.message !== 'ok') {
      throw new Error(label + ' returned a non-success envelope');
    }
  } else if (
    typeof result.json.code !== 'string' ||
    result.json.data !== null
  ) {
    throw new Error(label + ' returned an invalid error envelope');
  }
  return result;
}

async function expectPageEnvelope(path, options, label) {
  const result = await expectEnvelope(path, options, 200, label);
  const data = result.json.data;
  if (
    !data ||
    !Array.isArray(data.items) ||
    !Number.isInteger(data.total) ||
    !Number.isInteger(data.page) ||
    !Number.isInteger(data.pageSize)
  ) {
    throw new Error(label + ' did not return the pagination envelope');
  }
  return result;
}

async function signIn(email, password, label) {
  const result = await expectStatus(
    '/api/auth/sign-in/email',
    {
      method: 'POST',
      headers: { origin: ORIGIN },
      body: JSON.stringify({ email, password }),
    },
    200,
    label + ' sign-in'
  );
  return cookieHeader(result.response);
}

async function expectCsv(path, cookie) {
  const result = await expectStatus(
    path,
    { method: 'GET', cookie },
    200,
    'audit CSV export'
  );
  const contentType = result.response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('text/csv')) {
    throw new Error('audit CSV export did not return text/csv');
  }
  if (!result.text.startsWith('"id"')) {
    throw new Error('audit CSV export has an unexpected header');
  }
}

function requireMediaFixture(name, value) {
  if (!value) {
    throw new Error(name + ' is required when INTEGRATION_MEDIA_SMOKE=true');
  }
  return value;
}

function requireTeacherFixture(name, value) {
  if (!value) {
    throw new Error(
      name + ' is required when INTEGRATION_TEACHER_ISOLATION_SMOKE=true'
    );
  }
  return value;
}

async function expectPlaybackToken(path, options, label) {
  const result = await expectEnvelope(path, options, 200, label);
  const data = result.json.data;
  if (
    !data ||
    typeof data.playbackToken !== 'string' ||
    typeof data.manifestUrl !== 'string' ||
    typeof data.expiresAt !== 'string'
  ) {
    throw new Error(label + ' returned an invalid playback authorization');
  }
  return data;
}

async function runMediaSmoke(adminCookie, learnerCookie) {
  if (!MEDIA_SMOKE) return [];

  const checks = [];
  await expectPageEnvelope(
    '/api/admin/media-assets?page=1&pageSize=20',
    { method: 'GET', cookie: adminCookie },
    'admin media assets'
  );
  checks.push('media-assets');

  await expectEnvelope(
    '/api/admin/storage/capacity',
    { method: 'GET', cookie: adminCookie },
    200,
    'storage capacity'
  );
  checks.push('storage-capacity');

  const videoAssetId = requireMediaFixture(
    'INTEGRATION_VIDEO_ASSET_ID',
    FIXTURE.videoAssetId || FIXTURE.mediaAssetId
  );
  const adminPlayback = await expectPlaybackToken(
    '/api/admin/media-assets/' + videoAssetId + '/playback-token',
    { method: 'POST', cookie: adminCookie, headers: { origin: ORIGIN } },
    'admin media playback token'
  );
  await expectStatus(
    adminPlayback.manifestUrl,
    { method: 'GET', cookie: adminCookie },
    200,
    'admin media manifest'
  );
  checks.push('admin-playback');

  const learnerPlayback = await expectPlaybackToken(
    '/api/me/lessons/' + FIXTURE.restrictedLessonId + '/playback-token',
    { method: 'POST', cookie: learnerCookie, headers: { origin: ORIGIN } },
    'learner playback token'
  );
  await expectStatus(
    learnerPlayback.manifestUrl,
    { method: 'GET', cookie: learnerCookie },
    200,
    'learner media manifest'
  );
  checks.push('learner-playback');

  const attachmentId = requireMediaFixture(
    'INTEGRATION_SUBMISSION_ATTACHMENT_ID',
    FIXTURE.submissionAttachmentId
  );
  const attachment = await expectEnvelope(
    '/api/admin/submission-attachments/' + attachmentId + '/download-token',
    { method: 'POST', cookie: adminCookie, headers: { origin: ORIGIN } },
    200,
    'admin attachment download token'
  );
  if (
    typeof attachment.json.data?.downloadUrl !== 'string' ||
    typeof attachment.json.data?.expiresAt !== 'string'
  ) {
    throw new Error('admin attachment download token returned invalid data');
  }
  checks.push('attachment-download');

  if (FIXTURE.portfolioCaseId) {
    const publicPlayback = await expectPlaybackToken(
      '/api/public/portfolio/' + FIXTURE.portfolioCaseId + '/playback-token',
      { method: 'POST', headers: { origin: ORIGIN } },
      'public portfolio playback token'
    );
    await expectStatus(
      publicPlayback.manifestUrl,
      { method: 'GET' },
      200,
      'public portfolio manifest'
    );
    checks.push('public-playback');
  }

  return checks;
}

async function runTeacherIsolationSmoke(teacherACookie, teacherBCookie) {
  if (!TEACHER_ISOLATION_SMOKE) return [];

  const teacherACourseId = requireTeacherFixture(
    'INTEGRATION_TEACHER_A_COURSE_ID',
    FIXTURE.teacherACourseId
  );
  const teacherBCourseId = requireTeacherFixture(
    'INTEGRATION_TEACHER_B_COURSE_ID',
    FIXTURE.teacherBCourseId
  );
  const teacherASubmissionId = requireTeacherFixture(
    'INTEGRATION_TEACHER_A_SUBMISSION_ID',
    FIXTURE.teacherASubmissionId
  );
  const teacherBSubmissionId = requireTeacherFixture(
    'INTEGRATION_TEACHER_B_SUBMISSION_ID',
    FIXTURE.teacherBSubmissionId
  );
  const teacherAMediaAssetId = requireTeacherFixture(
    'INTEGRATION_TEACHER_A_MEDIA_ASSET_ID',
    FIXTURE.teacherAMediaAssetId
  );
  const teacherBMediaAssetId = requireTeacherFixture(
    'INTEGRATION_TEACHER_B_MEDIA_ASSET_ID',
    FIXTURE.teacherBMediaAssetId
  );

  const teacherAOptions = { method: 'GET', cookie: teacherACookie };
  const teacherBOptions = { method: 'GET', cookie: teacherBCookie };

  await expectEnvelope(
    '/api/admin/courses/' + teacherACourseId,
    teacherAOptions,
    200,
    'teacher A reads bound course'
  );
  await expectEnvelope(
    '/api/admin/courses/' + teacherBCourseId,
    teacherBOptions,
    200,
    'teacher B reads bound course'
  );
  await expectEnvelope(
    '/api/admin/courses/' + teacherBCourseId,
    teacherAOptions,
    403,
    'teacher A denied unbound course'
  );
  await expectEnvelope(
    '/api/admin/courses/' + teacherACourseId,
    teacherBOptions,
    403,
    'teacher B denied unbound course'
  );

  await expectPageEnvelope(
    '/api/admin/submissions/' + teacherASubmissionId + '/reviews',
    teacherAOptions,
    'teacher A reads bound submission'
  );
  await expectPageEnvelope(
    '/api/admin/submissions/' + teacherBSubmissionId + '/reviews',
    teacherBOptions,
    'teacher B reads bound submission'
  );
  await expectEnvelope(
    '/api/admin/submissions/' + teacherBSubmissionId + '/reviews',
    teacherAOptions,
    403,
    'teacher A denied other teacher submission'
  );
  await expectEnvelope(
    '/api/admin/submissions/' + teacherASubmissionId + '/reviews',
    teacherBOptions,
    403,
    'teacher B denied other teacher submission'
  );

  await expectPlaybackToken(
    '/api/admin/media-assets/' + teacherAMediaAssetId + '/playback-token',
    { method: 'POST', cookie: teacherACookie, headers: { origin: ORIGIN } },
    'teacher A reads bound private media'
  );
  await expectPlaybackToken(
    '/api/admin/media-assets/' + teacherBMediaAssetId + '/playback-token',
    { method: 'POST', cookie: teacherBCookie, headers: { origin: ORIGIN } },
    'teacher B reads bound private media'
  );
  await expectEnvelope(
    '/api/admin/media-assets/' + teacherBMediaAssetId + '/playback-token',
    { method: 'POST', cookie: teacherACookie, headers: { origin: ORIGIN } },
    404,
    'teacher A denied other teacher private media'
  );
  await expectEnvelope(
    '/api/admin/media-assets/' + teacherAMediaAssetId + '/playback-token',
    { method: 'POST', cookie: teacherBCookie, headers: { origin: ORIGIN } },
    404,
    'teacher B denied other teacher private media'
  );

  return [
    'teacher-course-isolation',
    'teacher-submission-isolation',
    'teacher-private-media-isolation',
  ];
}

async function main() {
  const adminCookie = await signIn(
    required('INTEGRATION_ADMIN_EMAIL'),
    required('INTEGRATION_ADMIN_PASSWORD'),
    'admin'
  );
  const learnerCookie = await signIn(
    required('INTEGRATION_LEARNER_EMAIL'),
    required('INTEGRATION_LEARNER_PASSWORD'),
    'learner'
  );
  let teacherChecks = [];
  if (TEACHER_ISOLATION_SMOKE) {
    const teacherACookie = await signIn(
      required('INTEGRATION_TEACHER_A_EMAIL'),
      required('INTEGRATION_TEACHER_A_PASSWORD'),
      'teacher A'
    );
    const teacherBCookie = await signIn(
      required('INTEGRATION_TEACHER_B_EMAIL'),
      required('INTEGRATION_TEACHER_B_PASSWORD'),
      'teacher B'
    );
    teacherChecks = await runTeacherIsolationSmoke(
      teacherACookie,
      teacherBCookie
    );
  }

  await expectStatus('/health/live', {}, 200, 'liveness');
  await expectStatus('/health/ready', {}, 200, 'readiness');
  await expectEnvelope(
    '/api/admin/permissions',
    {},
    401,
    'unauthenticated permissions'
  );

  const adminOptions = { method: 'GET', cookie: adminCookie };
  const learnerOptions = { method: 'GET', cookie: learnerCookie };

  // identity slices
  await expectEnvelope(
    '/api/me/permissions',
    adminOptions,
    200,
    'admin permissions'
  );
  await expectEnvelope(
    '/api/me/permissions',
    learnerOptions,
    200,
    'learner permissions'
  );
  await expectEnvelope('/api/me/profile', adminOptions, 200, 'admin profile');
  await expectEnvelope(
    '/api/me/profile',
    learnerOptions,
    200,
    'learner profile'
  );

  for (const path of [
    '/api/admin/permissions',
    '/api/admin/roles',
    '/api/admin/users?page=1&pageSize=20',
    '/api/admin/courses?page=1&pageSize=20',
    '/api/admin/courses/' + FIXTURE.restrictedCourseId + '/access-grants',
    '/api/admin/course-orders?page=1&pageSize=20',
    '/api/admin/assignments?page=1&pageSize=20',
    '/api/admin/assignments/' + FIXTURE.assignmentId + '/submissions',
    '/api/admin/submissions/' + FIXTURE.submissionId + '/reviews',
    '/api/admin/audit-logs?page=1&pageSize=20',
    '/api/admin/alerts?page=1&pageSize=20',
  ]) {
    await expectPageEnvelope(path, adminOptions, 'admin GET ' + path);
  }
  for (const path of [
    '/api/admin/courses/' + FIXTURE.restrictedCourseId,
    '/api/admin/courses/' + FIXTURE.restrictedCourseId + '/teachers',
    '/api/admin/courses/' + FIXTURE.restrictedCourseId + '/chapters',
    '/api/admin/chapters/' + FIXTURE.restrictedChapterId + '/lessons',
    '/api/admin/site-content/site-config',
    '/api/admin/site-content/home-content',
  ]) {
    await expectEnvelope(path, adminOptions, 200, 'admin GET ' + path);
  }
  // admin user detail + role-permissions (resolve id from list responses)
  const profileResult = await expectEnvelope(
    '/api/me/profile',
    adminOptions,
    200,
    'admin profile detail'
  );
  const adminUserId = profileResult.json.data?.id;
  if (adminUserId) {
    await expectEnvelope(
      '/api/admin/users/' + adminUserId,
      adminOptions,
      200,
      'admin user detail'
    );
  }
  const rolesResult = await expectPageEnvelope(
    '/api/admin/roles',
    adminOptions,
    'admin roles page'
  );
  const firstRoleId = rolesResult.json.data?.items?.[0]?.id;
  if (firstRoleId) {
    await expectEnvelope(
      '/api/admin/roles/' + firstRoleId + '/permissions',
      adminOptions,
      200,
      'admin role permissions'
    );
  }

  // site-content preview + versions
  for (const key of ['site-config', 'home-content']) {
    await expectEnvelope(
      '/api/admin/site-content/' + key + '/preview',
      adminOptions,
      200,
      'preview ' + key
    );
    await expectEnvelope(
      '/api/admin/site-content/' + key + '/versions',
      adminOptions,
      200,
      'versions ' + key
    );
  }

  // public endpoints (no cookie)
  const noAuthOptions = { method: 'GET' };
  await expectPageEnvelope(
    '/api/public/courses',
    noAuthOptions,
    'public courses'
  );
  await expectEnvelope(
    '/api/public/courses/' + FIXTURE.restrictedCourseId,
    noAuthOptions,
    200,
    'public course detail'
  );
  await expectEnvelope(
    '/api/public/site-config',
    noAuthOptions,
    200,
    'public site-config'
  );
  await expectEnvelope(
    '/api/public/home-content',
    noAuthOptions,
    200,
    'public home-content'
  );
  await expectEnvelope(
    '/api/public/courses/00000000-0000-4000-8000-000000009999',
    noAuthOptions,
    404,
    'missing public course'
  );

  await expectCsv('/api/admin/exports/audit-logs.csv', adminCookie);

  for (const path of [
    '/api/me/courses?page=1&pageSize=20',
    '/api/me/courses/' + FIXTURE.restrictedCourseId + '/progress',
    '/api/me/assignments/' + FIXTURE.assignmentId + '/submissions',
    '/api/me/course-access-grants?page=1&pageSize=20',
  ]) {
    await expectPageEnvelope(path, learnerOptions, 'learner GET ' + path);
  }
  for (const path of [
    '/api/me/courses/' + FIXTURE.restrictedCourseId,
    '/api/me/lessons/' + FIXTURE.restrictedLessonId,
  ]) {
    await expectEnvelope(path, learnerOptions, 200, 'learner GET ' + path);
  }

  await expectEnvelope(
    '/api/admin/permissions',
    learnerOptions,
    403,
    'learner denied admin permissions'
  );
  await expectEnvelope(
    '/api/me/courses/00000000-0000-4000-8000-000000009999',
    learnerOptions,
    404,
    'missing learner course'
  );

  await expectEnvelope(
    '/api/admin/courses',
    {
      method: 'POST',
      cookie: adminCookie,
      headers: { origin: ORIGIN },
      body: JSON.stringify({ title: '' }),
    },
    400,
    'invalid course write'
  );
  await expectEnvelope(
    '/api/me/lessons/' + FIXTURE.restrictedLessonId + '/progress',
    {
      method: 'PUT',
      cookie: learnerCookie,
      headers: { origin: 'https://invalid.integration.example' },
      body: JSON.stringify({ completed: false }),
    },
    403,
    'cross-origin progress write'
  );
  await expectEnvelope(
    '/api/admin/course-orders/' + FIXTURE.paidOrderId + '/cancel',
    {
      method: 'POST',
      cookie: adminCookie,
      headers: { origin: ORIGIN },
    },
    409,
    'invalid order transition'
  );
  await expectEnvelope(
    '/api/admin/course-orders/' + FIXTURE.pendingOrderId + '/confirm',
    {
      method: 'POST',
      cookie: adminCookie,
      headers: { origin: ORIGIN },
      body: JSON.stringify({
        currentPassword: '__invalid_integration_password__',
      }),
    },
    403,
    'invalid current password'
  );

  const mediaChecks = await runMediaSmoke(adminCookie, learnerCookie);

  console.log(
    JSON.stringify(
      {
        status: 'ok',
        baseUrl: BASE_URL,
        checks: [
          'health',
          'cookie-session',
          'me-permissions',
          'me-profile',
          'admin-user-detail',
          'role-permissions',
          'site-content-preview',
          'site-content-versions',
          'public-endpoints',
          'admin-read',
          'learner-read',
          'csv-export',
          '401',
          '403',
          '404',
          '409',
          '400',
          ...mediaChecks,
          ...teacherChecks,
        ],
        mediaSmoke: MEDIA_SMOKE,
        teacherIsolationSmoke: TEACHER_ISOLATION_SMOKE,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error('[integration-smoke] ' + error.message);
  process.exitCode = 1;
});
