import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('me attachments POST requires active verified email cookie session', async () => {
  const route = await read('src/routes/api/me/attachments.ts');
  const session = await read('src/core/auth/session.ts');
  assert.match(route, /POST/);
  assert.match(route, /requireActiveSessionUser/);
  assert.match(session, /eq\(user\.emailVerified, true\)/);
});

test('attachment upload enforces Idempotency-Key', async () => {
  const route = await read('src/routes/api/me/attachments.ts');
  assert.match(route, /Idempotency-Key/);
  assert.match(route, /IDEMPOTENCY_CONFLICT/);
});

test('attachment upload accepts learner document and video submissions', async () => {
  const validation = await import('../../src/modules/media/validation.ts');
  assert.deepEqual(
    [...validation.ALLOWED_ATTACHMENT_MIMES],
    [
      'image/jpeg',
      'image/png',
      'image/gif',
      'image/webp',
      'application/pdf',
      'video/mp4',
      'video/webm',
    ]
  );
  assert.equal(validation.MEDIA_UPLOAD_LIMITS.attachment, 50 * 1024 * 1024);
});

test('attachment upload enforces 50 MB size limit', async () => {
  const validation = await import('../../src/modules/media/validation.ts');
  assert.equal(validation.MEDIA_UPLOAD_LIMITS.attachment, 50 * 1024 * 1024);
});

test('attachment creates kind=attachment in private-business', async () => {
  const { bucketClassForUploadKind } =
    await import('../../src/modules/media/upload-service.ts');
  assert.equal(bucketClassForUploadKind('attachment'), 'private-business');
});

test('attachment Key uses attachments/{userId}/{assetId}/original.{ext} format', async () => {
  const keys = await read('src/modules/media/keys.ts');
  assert.match(keys, /attachmentObjectKey/);
  assert.match(keys, /attachments\//);
});

test('attachment records ownerUserId and pendingExpiresAt for 24 hours', async () => {
  const service = await read('src/modules/media/upload-service.ts');
  assert.match(
    service,
    /ownerUserId:[\s\S]*?input\.kind === 'attachment'[\s\S]*?input\.actorId[\s\S]*?: null/
  );
  assert.match(service, /ATTACHMENT_PENDING_TTL_MS/);
  assert.match(service, /pendingExpiresAt/);
});

test('attachment enforces pending limits: max 10 per user, 500MB total', async () => {
  const uploadRequests = await read('src/modules/media/upload-requests.ts');
  assert.match(uploadRequests, /500 \* 1024 \* 1024/);
  assert.match(uploadRequests, /> 10/);
});

test('attachment enforces rate limit: 20 per rolling hour', async () => {
  const uploadRequests = await read('src/modules/media/upload-requests.ts');
  assert.match(uploadRequests, /ATTACHMENT_RATE_LIMITED/);
  assert.match(uploadRequests, />= 20/);
});

test('attachment requires ClamAV scan and fails closed', async () => {
  const validation = await import('../../src/modules/media/validation.ts');
  assert.throws(
    () => validation.assertClamAvClean({ status: 'unavailable' }),
    (error) => error.code === 'MEDIA_SCAN_UNAVAILABLE'
  );
});

test('attachment returns 201 with the frozen response fields', async () => {
  const service = await read('src/modules/media/upload-service.ts');
  assert.match(
    service,
    /responseStatus = input\.kind === 'video' \? 202 : 201/
  );
  for (const field of [
    'originalName',
    'mimeType',
    'sizeBytes',
    'status',
    'pendingExpiresAt',
  ]) {
    assert.match(service, new RegExp(field));
  }
});

test('attachment response does not expose internal storage fields', async () => {
  const { serializeAttachmentAsset } =
    await import('../../src/modules/media/upload-service.ts');
  const result = serializeAttachmentAsset({
    id: 'asset-1',
    originalName: 'work.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 12,
    status: 'ready',
    pendingExpiresAt: new Date('2026-07-20T00:00:00.000Z'),
    sourceKey: 'attachments/user/asset/original.pdf',
    bucketClass: 'private-business',
    manifestKey: null,
    leaseOwner: null,
  });
  assert.deepEqual(Object.keys(result), [
    'id',
    'originalName',
    'mimeType',
    'sizeBytes',
    'status',
    'pendingExpiresAt',
  ]);
});
