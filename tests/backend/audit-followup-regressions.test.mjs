import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('upgrade migration backfills new permissions for the system admin role', async () => {
  const migration = await read('drizzle/0010_secret_george_stacy.sql');

  assert.match(migration, /INSERT INTO "permission"/i);
  assert.match(migration, /ON CONFLICT \("code"\) DO UPDATE/i);
  assert.match(migration, /INSERT INTO "role_permission"/i);
  assert.match(migration, /"name" = 'admin'.*"is_system" = true/is);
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
    assert.match(migration, new RegExp(code.replace('.', '\\.'), 'i'));
  }
});

test('ordinary-user images are capped while streaming and have user quotas', async () => {
  const [route, service, requests] = await Promise.all([
    read('src/routes/api/me/images.ts'),
    read('src/modules/media/upload-service.ts'),
    read('src/modules/media/upload-requests.ts'),
  ]);

  assert.match(route, /parseUserImageUpload/);
  assert.doesNotMatch(route, /parseAdminMediaUpload/);
  assert.match(service, /export async function parseUserImageUpload/);
  assert.match(service, /maxFileBytes:\s*50 \* 1024 \* 1024/);
  assert.match(service, /endpointScope:.*'me-images'/s);
  assert.match(requests, /IMAGE_RATE_LIMITED/);
  assert.match(requests, /endpointScope, 'me-images'/);
  assert.match(service, /assertUserImageStorageLimit/);
  assert.match(service, /IMAGE_STORAGE_LIMIT/);
});

test('custom config input failures carry VALIDATION_ERROR', async () => {
  const service = await read('src/modules/config/service.ts');
  const replacement = service.slice(
    service.indexOf('export async function replaceCustomConfigs')
  );

  assert.match(service, /function configValidationError/);
  assert.match(service, /code:\s*'VALIDATION_ERROR'/);
  assert.doesNotMatch(
    replacement,
    /throw new Error\(`(?:Reserved|Invalid|Duplicate) key/
  );
  assert.match(replacement, /throw configValidationError\(`Reserved key/);
  assert.match(replacement, /throw configValidationError\(`Invalid key/);
  assert.match(replacement, /throw configValidationError\(`Duplicate key/);
});

test('custom config validation errors map as client input failures at runtime', async () => {
  const { replaceCustomConfigs } =
    await import('../../src/modules/config/service.ts');
  const hasValidationCode = (error) => error?.code === 'VALIDATION_ERROR';

  await assert.rejects(
    replaceCustomConfigs([{ key: 'auth_secret', value: 'blocked' }]),
    hasValidationCode
  );
  await assert.rejects(
    replaceCustomConfigs([{ key: 'invalid key', value: 'blocked' }]),
    hasValidationCode
  );
  await assert.rejects(
    replaceCustomConfigs([
      { key: 'duplicate.key', value: 'one' },
      { key: 'duplicate.key', value: 'two' },
    ]),
    hasValidationCode
  );
});

test('last-admin mutations use the request email-verification policy', async () => {
  const [session, rbac, users, rolesRoute, statusRoute] = await Promise.all([
    read('src/core/auth/session.ts'),
    read('src/modules/rbac/service.ts'),
    read('src/modules/users/service.ts'),
    read('src/routes/api/admin/users/$userId/roles.ts'),
    read('src/routes/api/admin/users/$userId/status.ts'),
  ]);

  assert.match(
    session,
    /return \{ session, user: currentUser, requireEmailVerification \}/
  );
  assert.match(
    rbac,
    /getActiveAdminCount\([\s\S]*?tx,[\s\S]*?requireEmailVerification[\s\S]*?\)/
  );
  assert.match(
    rbac,
    /!requireEmailVerification \|\| assignment\.userEmailVerified/
  );
  assert.match(
    rbac,
    /!requireEmailVerification \|\| targetUser\.emailVerified/
  );
  assert.match(users, /requireEmailVerification: boolean/);
  assert.match(
    users,
    /if \(input\.requireEmailVerification\)[\s\S]*?eq\(user\.emailVerified, true\)/
  );
  assert.match(rolesRoute, /current\.requireEmailVerification/);
  assert.match(
    statusRoute,
    /requireEmailVerification: current\.requireEmailVerification/
  );
});

test('content writers can upload editor images but cannot upload video', async () => {
  const [session, mediaRoute, client, editor] = await Promise.all([
    read('src/core/auth/session.ts'),
    read('src/routes/api/admin/media-assets/index.ts'),
    read('src/lib/media-upload-client.ts'),
    read('src/components/rich-text-editor.tsx'),
  ]);

  assert.match(session, /export async function requireAnyPermission/);
  assert.match(
    mediaRoute,
    /requireAnyPermission\([\s\S]*?'media\.write'[\s\S]*?'site-content\.write'/
  );
  assert.match(
    mediaRoute,
    /hasPermission\(current\.user\.id, 'media\.write'\)/
  );
  assert.match(
    mediaRoute,
    /const parseUpload = canWriteMedia[\s\S]*?parseAdminMediaUpload[\s\S]*?parseUserImageUpload/
  );
  assert.match(mediaRoute, /candidateKind === 'video' && !canWriteMedia/);
  assert.match(client, /uploadAdminImage/);
  assert.match(editor, /uploadAdminImage/);
});

test('public inquiry burst limit returns the standard error envelope', async () => {
  const route = await read('src/routes/api/public/inquiries.ts');

  assert.match(route, /respErr\('INQUIRY_RATE_LIMITED'/);
  assert.match(route, /status:\s*429/);
  assert.match(route, /headers:\s*limited\.headers/);
  assert.doesNotMatch(route, /if \(limited\) return limited/);
});
