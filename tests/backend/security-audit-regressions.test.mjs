import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('settings and credits permissions are registered and used exactly', async () => {
  const [
    permissions,
    config,
    customConfig,
    settingsTest,
    credits,
    userCredits,
  ] = await Promise.all([
    read('src/core/auth/permissions.ts'),
    read('src/routes/api/admin/config.ts'),
    read('src/routes/api/admin/config/custom.ts'),
    read('src/routes/api/admin/settings/test.ts'),
    read('src/routes/api/admin/credits.ts'),
    read('src/routes/api/admin/users/credits.ts'),
  ]);

  for (const code of [
    'settings.read',
    'settings.write',
    'credits.read',
    'credits.write',
    'tickets.read',
    'tickets.write',
    'invite-codes.read',
    'invite-codes.write',
    'payments.read',
  ]) {
    const escapedCode = code.replace('.', '\\.');
    assert.match(permissions, new RegExp(`code:\\s*'${escapedCode}'`));
  }
  assert.match(config, /requireAdminPermission\(request, 'settings\.read'\)/);
  assert.match(config, /requireAdminPermission\(request, 'settings\.write'\)/);
  assert.match(customConfig, /settings\.read/);
  assert.match(customConfig, /settings\.write/);
  assert.match(settingsTest, /settings\.write/);
  assert.match(credits, /credits\.read/);
  assert.match(userCredits, /credits\.write/);

  const [tickets, ticket, invites, orders, subscriptions] = await Promise.all([
    read('src/routes/api/admin/tickets.ts'),
    read('src/routes/api/admin/tickets/$id.ts'),
    read('src/routes/api/admin/invite-codes.ts'),
    read('src/routes/api/admin/orders.ts'),
    read('src/routes/api/admin/subscriptions.ts'),
  ]);
  assert.match(tickets, /tickets\.read/);
  assert.match(ticket, /tickets\.write/);
  assert.match(invites, /invite-codes\.read/);
  assert.match(invites, /invite-codes\.write/);
  assert.match(orders, /payments\.read/);
  assert.match(subscriptions, /payments\.read/);

  const combined = [
    config,
    customConfig,
    settingsTest,
    credits,
    userCredits,
    tickets,
    ticket,
    invites,
    orders,
    subscriptions,
  ].join('\n');
  assert.doesNotMatch(combined, /admin\.settings\.|admin\.\*/);
});

test('localized admin routes keep stable error codes and hide unknown errors', async () => {
  const paths = [
    'src/routes/api/admin/config.ts',
    'src/routes/api/admin/config/custom.ts',
    'src/routes/api/admin/credits.ts',
    'src/routes/api/admin/users/credits.ts',
    'src/routes/api/admin/posts.ts',
    'src/routes/api/admin/categories.ts',
    'src/routes/api/admin/tickets.ts',
    'src/routes/api/admin/tickets/$id.ts',
    'src/routes/api/tickets.ts',
    'src/routes/api/tickets/$id.ts',
    'src/routes/api/credits.ts',
    'src/routes/api/apikeys.ts',
    'src/routes/api/invite-codes/validate.ts',
    'src/routes/api/invite-codes/redeem.ts',
  ];
  const combined = (await Promise.all(paths.map(read))).join('\n');

  assert.doesNotMatch(combined, /respErr\(error\.message/);
  assert.doesNotMatch(combined, /respErr\(e\?\.message/);
  assert.doesNotMatch(combined, /respErr\('[^']*[\u4e00-\u9fff][^']*'\)/);
  assert.match(combined, /requireAdminPermission/);
  assert.match(combined, /respErrorFromUnknown/);
});

test('legacy image upload is disabled and callers use scoped safe media pipelines', async () => {
  const [legacyRoute, userRoute, uploader, editor, client, apiDocs] =
    await Promise.all([
      read('src/routes/api/storage/upload-image.ts'),
      read('src/routes/api/me/images.ts'),
      read('src/components/image-uploader.tsx'),
      read('src/components/rich-text-editor.tsx'),
      read('src/lib/media-upload-client.ts'),
      read('docs/backend/API.md'),
    ]);

  assert.match(legacyRoute, /LEGACY_UPLOAD_DISABLED/);
  assert.doesNotMatch(
    legacyRoute,
    /request\.formData|arrayBuffer|writeFile|image\/svg\+xml/
  );
  assert.doesNotMatch(`${uploader}\n${editor}`, /\/api\/storage\/upload-image/);
  assert.match(uploader, /uploadUserImage/);
  assert.match(editor, /uploadAdminImage/);
  assert.match(client, /apiPost/);
  assert.match(client, /\/api\/admin\/media-assets\//);
  assert.match(client, /\/api\/me\/images/);
  assert.match(client, /Idempotency-Key/);
  assert.match(client, /formData\.append\('kind', 'image'\)/);
  assert.match(userRoute, /requireActiveSessionUser/);
  assert.match(userRoute, /requireSafeMutationOrigin/);
  assert.match(userRoute, /parseUserImageUpload/);
  assert.doesNotMatch(userRoute, /parseAdminMediaUpload/);
  assert.match(userRoute, /validateAndUploadMedia/);
  assert.match(apiDocs, /POST `?\/api\/me\/images`?/);
});

test('an active assignment has one unambiguous course authorization context', async () => {
  const [schema, courseService, submissions, lifecycle, migration] =
    await Promise.all([
      read('src/config/db/schema.postgres.ts'),
      read('src/modules/courses/content-service.ts'),
      read('src/modules/submissions/service.ts'),
      read('src/modules/courses/lifecycle-service.ts'),
      read('drizzle/0010_secret_george_stacy.sql'),
    ]);

  assert.match(schema, /uniqueIndex\('uq_lesson_assignment_active'\)/);
  assert.match(schema, /table\.deletedAt[\s\S]*?IS NULL/);
  assert.match(courseService, /ASSIGNMENT_IN_USE/);
  assert.match(courseService, /uq_lesson_assignment_active|isUniqueConflict/);
  assert.match(submissions, /loadPublishedAssignmentContext/);
  assert.match(lifecycle, /validatePublishedSnapshotReferences/);
  assert.match(lifecycle, /row\?\.courseId !== input\.courseId/);
  assert.match(lifecycle, /COURSE_SNAPSHOT_INVALID/);
  assert.match(migration, /HAVING count\(\*\) > 1/i);
  assert.match(migration, /RAISE EXCEPTION/);
  assert.match(migration, /uq_lesson_assignment_active/);

  const contextResolver = submissions.slice(
    submissions.indexOf('async function getAssignmentContext'),
    submissions.indexOf('type SubmissionContext')
  );
  assert.doesNotMatch(contextResolver, /orderBy\([\s\S]*?limit\(1\)/);
});

test('all last-admin mutations share one PostgreSQL transaction lock', async () => {
  const [lock, rbac, users] = await Promise.all([
    read('src/lib/postgres-invariants.ts'),
    read('src/modules/rbac/service.ts'),
    read('src/modules/users/service.ts'),
  ]);

  assert.match(lock, /pg_advisory_xact_lock/);
  assert.match(lock, /LAST_ADMIN_INVARIANT/);
  assert.match(rbac, /lockLastAdminInvariant/);
  assert.match(users, /lockLastAdminInvariant/);
  assert.match(rbac, /eq\(user\.emailVerified, true\)/);
  assert.match(rbac, /eq\(role\.isSystem, true\)/);

  const removeRole = rbac.slice(
    rbac.indexOf('export async function removeRoleFromUser'),
    rbac.indexOf('export async function updateRole')
  );
  assert.ok(
    removeRole.indexOf('lockLastAdminInvariant') <
      removeRole.indexOf('getActiveAdminCount')
  );
  const replaceRoles = rbac.slice(
    rbac.indexOf('export async function replaceUserRoles'),
    rbac.indexOf('export async function syncRegisteredPermissions')
  );
  assert.ok(
    replaceRoles.indexOf('lockLastAdminInvariant') <
      replaceRoles.indexOf('getActiveAdminCount')
  );
});

test('auth policy bypasses the one-hour cache and OAuth switches gate providers', async () => {
  const [configService, auth, authRoute, session, client] = await Promise.all([
    read('src/modules/config/service.ts'),
    read('src/core/auth/index.ts'),
    read('src/routes/api/auth/$.ts'),
    read('src/core/auth/session.ts'),
    read('src/core/auth/client.ts'),
  ]);

  assert.match(configService, /AUTH_SENSITIVE_CONFIG_KEYS/);
  assert.match(configService, /export async function getAuthConfigs/);
  assert.match(configService, /inArray\(config\.name/);
  assert.match(authRoute, /getAuthConfigs/);
  assert.match(session, /getAuthConfigs/);

  assert.match(auth, /configs\.google_auth_enabled === 'true'/);
  assert.match(auth, /configs\.github_auth_enabled === 'true'/);
  const signature = auth.slice(
    auth.indexOf('function getSocialSignature'),
    auth.indexOf('function getAuthPlugins')
  );
  assert.match(signature, /google_auth_enabled/);
  assert.match(signature, /github_auth_enabled/);
  const plugins = auth.slice(
    auth.indexOf('function getAuthPlugins'),
    auth.indexOf('function emailChangeVerificationPlugin')
  );
  assert.match(plugins, /google_auth_enabled/);
  assert.match(client, /configs\.google_auth_enabled === 'true'/);
});

test('formal inquiry quota is reserved only after validation and is serialized', async () => {
  const [service, route, locks] = await Promise.all([
    read('src/modules/inquiries/service.ts'),
    read('src/routes/api/public/inquiries.ts'),
    read('src/lib/postgres-invariants.ts'),
  ]);
  const create = service.slice(
    service.indexOf('export async function createInquiry')
  );
  assert.ok(
    create.indexOf('parseInquiryInput') < create.indexOf('verifyTurnstile')
  );
  assert.ok(
    create.indexOf('verifyTurnstile') < create.indexOf('reserveAttempt')
  );
  assert.match(service, /lockInquiryQuotaInvariant/);
  assert.match(locks, /INQUIRY_QUOTA_INVARIANT/);
  assert.match(locks, /pg_advisory_xact_lock/);
  assert.match(route, /enforceMinIntervalRateLimit/);

  const reserve = service.slice(
    service.indexOf('async function reserveAttempt'),
    service.indexOf('function publicInquiry')
  );
  assert.ok(
    reserve.indexOf('if (limited)') < reserve.indexOf('.insert(inquiryAttempt)')
  );
});
