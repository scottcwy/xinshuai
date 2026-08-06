import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('direct upload service validates server-owned video keys and HEAD metadata', async () => {
  const direct = await import('../../src/modules/media/direct-upload.ts');

  assert.equal(
    direct.directVideoObjectKey('assignment', 'actor-1', 'asset-1', 'mp4'),
    'assignment-media/actor-1/asset-1/original.mp4'
  );
  assert.equal(
    direct.directVideoObjectKey('admin-media', 'actor-1', 'asset-2', 'webm'),
    'media/source/asset-2/original.webm'
  );
  assert.throws(
    () =>
      direct.directVideoObjectKey(
        'assignment',
        'actor/escape',
        'asset-1',
        'mp4'
      ),
    (error) => error.code === 'MEDIA_KEY_INVALID'
  );
  assert.throws(
    () =>
      direct.assertDirectVideoObjectMatches(
        {
          exists: true,
          sizeBytes: 10,
          contentType: 'video/webm',
        },
        10,
        'video/mp4'
      ),
    (error) => error.code === 'MEDIA_UPLOAD_CONFIRM_MISMATCH'
  );
});

test('admin video routes use JSON direct-upload actions and shared service', async () => {
  const [authorize, confirm, cancel, service] = await Promise.all([
    read('src/routes/api/admin/media-assets/video/authorize.ts'),
    read('src/routes/api/admin/media-assets/video/confirm.ts'),
    read('src/routes/api/admin/media-assets/video/cancel.ts'),
    read('src/modules/media/admin-video-upload.ts'),
  ]);

  for (const route of [authorize, confirm, cancel]) {
    assert.doesNotMatch(route, /parseMultipart|formData\(/);
    assert.match(route, /requirePermission\(request, 'media\.write'\)/);
    assert.match(route, /requireSafeMutationOrigin/);
  }
  assert.match(authorize, /authorizeAdminVideoUpload/);
  assert.match(confirm, /confirmAdminVideoUpload/);
  assert.match(cancel, /cancelAdminVideoUpload/);
  assert.match(service, /authorizeDirectVideoUpload/);
  assert.match(service, /confirmDirectVideoUpload/);
  assert.match(service, /cancelDirectVideoUpload/);
  assert.match(authorize, /Idempotency-Key/);
  assert.match(service, /hasPermission\(actorId, 'media\.write'\)/);
});

test('assignment video routes forward idempotency keys without accepting video multipart', async () => {
  const [learner, manager] = await Promise.all([
    read(
      'src/routes/api/me/assignments/$assignmentId/media/video/authorize.ts'
    ),
    read(
      'src/routes/api/admin/courses/$courseId/assignments/$assignmentId/media/video/authorize.ts'
    ),
  ]);
  for (const route of [learner, manager]) {
    assert.match(route, /Idempotency-Key/);
    assert.doesNotMatch(route, /formData\(|parseMultipart/);
  }
});

test('confirm creates one pending media job and leaves the asset processing', async () => {
  const direct = await read('src/modules/media/direct-upload.ts');
  assert.match(direct, /status:\s*'processing'/);
  assert.match(direct, /kind:\s*input\.jobKind/);
  assert.match(direct, /mediaJob\.status, \['pending', 'running'\]/);
  assert.match(direct, /for\('update'\)/);
  assert.doesNotMatch(
    direct.slice(
      direct.indexOf('export async function confirmDirectVideoUpload'),
      direct.indexOf('export async function cancelDirectVideoUpload')
    ),
    /set\(\{\s*status:\s*'ready'/
  );
});

test('expired direct sessions are cleaned by the shared service', async () => {
  const [direct, management, assignment] = await Promise.all([
    read('src/modules/media/direct-upload.ts'),
    read('src/modules/media/management-service.ts'),
    read('src/modules/media/assignment-upload.ts'),
  ]);
  const cleanup = direct.slice(
    direct.indexOf('export async function cleanupExpiredDirectVideoUploads')
  );
  assert.match(cleanup, /eq\(mediaUploadSession\.kind, 'video'\)/);
  assert.match(
    cleanup,
    /eq\(mediaUploadSession\.scopeType, input\.scopeType\)/
  );
  assert.match(cleanup, /eq\(mediaUploadSession\.status, 'pending'\)/);
  assert.match(cleanup, /status: 'expired'/);
  assert.match(cleanup, /status: 'failed'/);
  assert.match(cleanup, /deletedAt: now/);
  assert.match(cleanup, /media\.video\.expire/);
  assert.match(management, /cleanupExpiredDirectVideoUploads/);
  assert.match(management, /scopeType: 'admin-media'/);

  const confirm = direct.slice(
    direct.indexOf('export async function confirmDirectVideoUpload'),
    direct.indexOf('export type CancelDirectVideoUploadInput')
  );
  assert.match(confirm, /pendingExpiresAt: null/);

  const assignmentCleanup = assignment.slice(
    assignment.indexOf('export async function cleanupAssignmentMedia')
  );
  assert.match(assignmentCleanup, /status: 'failed'/);
  assert.match(assignmentCleanup, /errorCode:.*MEDIA_UPLOAD_SESSION_EXPIRED/);
});

test('direct video errors are registered as stable HTTP contracts', async () => {
  const resp = await read('src/lib/resp.ts');
  for (const entry of [
    'COS_UPLOAD_FORBIDDEN: 403',
    'MEDIA_UPLOAD_SESSION_INVALID: 400',
    'MEDIA_UPLOAD_SESSION_EXPIRED: 409',
    'MEDIA_UPLOAD_CONFIRM_MISMATCH: 409',
    'MEDIA_INFECTED: 422',
    'MEDIA_DISK_SPACE_UNAVAILABLE: 503',
  ]) {
    assert.match(resp, new RegExp(entry), entry);
  }
});
