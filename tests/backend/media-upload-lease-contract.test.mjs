import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import * as mediaPolicy from '../../src/modules/media/policy.ts';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('upload lease policy keeps video separate and groups image uploads', () => {
  // media-upload-limits-v2: the legacy attachment upload kind is gone; only
  // image and video remain on the upload pipeline.
  assert.deepEqual([...mediaPolicy.MEDIA_UPLOAD_KINDS], ['image', 'video']);
  assert.deepEqual(
    [...mediaPolicy.MEDIA_UPLOAD_REQUEST_STATUSES],
    ['processing', 'succeeded', 'failed']
  );
  assert.equal(mediaPolicy.MEDIA_UPLOAD_SLOT_LIMITS.video, 1);
  assert.equal(mediaPolicy.MEDIA_UPLOAD_SLOT_LIMITS.nonVideo, 4);
  assert.equal(mediaPolicy.getMediaUploadSlotGroup('video'), 'video');
  assert.equal(mediaPolicy.getMediaUploadSlotGroup('image'), 'nonVideo');
  assert.equal(
    mediaPolicy.MEDIA_UPLOAD_IDEMPOTENCY_TTL_MS,
    24 * 60 * 60 * 1000
  );
  // multipart body 接收租约 60min（media-worker-size-budget-v1 §3.6）
  assert.equal(mediaPolicy.MEDIA_UPLOAD_LEASE_TTL_MS, 60 * 60 * 1000);
});

test('upload request service owns transactional idempotency and lease transitions', async () => {
  const service = await read('src/modules/media/upload-requests.ts');
  assert.match(service, /claimMediaUploadRequest/);
  assert.match(service, /completeMediaUploadRequest/);
  assert.match(service, /failMediaUploadRequest/);
  assert.match(service, /purgeExpiredMediaUploadRequests/);
  assert.match(service, /db\(\)\.transaction/);
  assert.match(service, /mediaUploadRequest/);
  assert.match(service, /for\(['"]update['"]\)/);
  assert.match(service, /MEDIA_UPLOAD_IN_PROGRESS/);
  assert.match(service, /IDEMPOTENCY_CONFLICT/);
  assert.match(service, /MEDIA_UPLOAD_BUSY/);
  assert.match(service, /leaseExpiresAt/);
  assert.match(service, /responseJson/);
});

test('upload request service serializes the global slot decision in PostgreSQL', async () => {
  const service = await read('src/modules/media/upload-requests.ts');
  assert.match(service, /pg_advisory_xact_lock/);
  assert.match(service, /processing/);
  assert.match(service, /lease_expires_at|leaseExpiresAt/);
});

test('upload finalization keeps the preflight kind bound to the final body', async () => {
  const service = await read('src/modules/media/upload-requests.ts');
  assert.match(service, /finalizeMediaUploadRequest/);
  assert.match(service, /current\.kind !== input\.kind/);
  assert.match(service, /preflightHash/);
});
