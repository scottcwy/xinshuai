import assert from 'node:assert/strict';
import { access, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  assertKeyBucketClass,
  backupObjectKey,
  mediaManifestObjectKey,
  mediaSegmentObjectKey,
  mediaSourceObjectKey,
  publicAssetObjectKey,
} from '../../src/modules/media/keys.ts';
import {
  assertAutomaticRetryAllowed,
  assertMediaAssetTransition,
  assertMediaBucketClass,
  assertMediaJobTransition,
  computeMediaJobRetryDelayMs,
  MEDIA_ASSET_STATUSES,
  MEDIA_BUCKET_CLASSES,
  MEDIA_JOB_RETRY_BACKOFF_MS,
  MEDIA_JOB_STATUSES,
  MEDIA_MAX_JOB_ATTEMPTS,
} from '../../src/modules/media/policy.ts';
import { validateCreateProcessingMediaAssetInput } from '../../src/modules/media/service.ts';
import {
  assertClamAvClean,
  assertDetectedMime,
  assertFfprobeVideo,
  assertUploadSize,
  MEDIA_UPLOAD_LIMITS,
  streamToTemporaryFile,
  withTemporaryMediaFile,
} from '../../src/modules/media/validation.ts';

const root = new URL('../../', import.meta.url);
const read = async (path) =>
  (await import('node:fs/promises')).readFile(new URL(path, root), 'utf8');

test('media schemas define assets, jobs, and claim indexes in every dialect', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /export const mediaAsset = table\(/);
    assert.match(schema, /export const mediaJob = table\(/);
    assert.match(schema, /sourceKey: .*source_key/);
    assert.match(schema, /manifestKey: .*manifest_key/);
    assert.match(schema, /leaseExpiresAt: .*lease_expires_at/);
    assert.match(schema, /idx_media_job_claim/);
  }
});

test('media service keeps asset and job creation in one transaction with conditional transitions', async () => {
  const service = await read('src/modules/media/service.ts');
  assert.match(service, /createProcessingMediaAsset/);
  assert.match(service, /db\(\)\.transaction/);
  assert.match(service, /status: 'processing'/);
  assert.match(service, /status: 'pending'/);
  assert.match(service, /eq\(mediaAsset\.status, input\.from\)/);
  assert.match(service, /eq\(mediaJob\.status, input\.from\)/);
  assert.match(service, /MEDIA_STATE_CONFLICT/);
});

test('tracked PostgreSQL migration contains the media foundation tables', async () => {
  const entries = await readdir(new URL('../../drizzle/', import.meta.url));
  const migrationName = entries.find((entry) => entry.endsWith('.sql'));
  assert.ok(migrationName, 'expected a tracked SQL migration');
  const migration = await read(`drizzle/${migrationName}`);
  assert.match(migration, /CREATE TABLE "media_asset"/);
  assert.match(migration, /CREATE TABLE "media_job"/);
  assert.match(migration, /idx_media_job_claim/);
});

test('media bucket and state policies are closed and transition-safe', () => {
  assert.deepEqual(
    [...MEDIA_BUCKET_CLASSES],
    ['public-assets', 'private-business', 'backup']
  );
  assert.deepEqual(
    [...MEDIA_ASSET_STATUSES],
    ['processing', 'ready', 'failed']
  );
  assert.deepEqual(
    [...MEDIA_JOB_STATUSES],
    ['pending', 'running', 'succeeded', 'failed']
  );
  assert.doesNotThrow(() => assertMediaBucketClass('private-business'));
  assert.throws(
    () => assertMediaBucketClass('arbitrary'),
    (error) => error.code === 'MEDIA_BUCKET_INVALID'
  );
  assert.doesNotThrow(() => assertMediaAssetTransition('processing', 'ready'));
  assert.doesNotThrow(() => assertMediaAssetTransition('failed', 'processing'));
  assert.throws(
    () => assertMediaAssetTransition('ready', 'processing'),
    (error) => error.code === 'MEDIA_ASSET_TRANSITION_INVALID'
  );
  assert.doesNotThrow(() => assertMediaJobTransition('pending', 'running'));
  assert.doesNotThrow(() => assertMediaJobTransition('running', 'failed'));
  assert.throws(
    () => assertMediaJobTransition('succeeded', 'running'),
    (error) => error.code === 'MEDIA_JOB_TRANSITION_INVALID'
  );
  assert.doesNotThrow(() =>
    assertAutomaticRetryAllowed(MEDIA_MAX_JOB_ATTEMPTS - 1)
  );
  assert.throws(
    () => assertAutomaticRetryAllowed(MEDIA_MAX_JOB_ATTEMPTS),
    (error) => error.code === 'MEDIA_RETRY_EXHAUSTED'
  );
});

test('ready video verification runs at 8-way asset concurrency and threads abort signals', async () => {
  const service = await read('src/modules/media/management-service.ts');
  assert.match(service, /MEDIA_ASSET_VERIFY_CONCURRENCY = 8/);
  const assetBody = service.slice(
    service.indexOf('export async function reconcileReadyVideoAsset'),
    service.indexOf('export async function reconcileReadyVideoAssetForList')
  );
  assert.match(assetBody, /signal\?: AbortSignal/);
  assert.match(assetBody, /signal,/);
  const batchBody = service.slice(
    service.indexOf('export async function reconcileReadyVideoAssets'),
    service.indexOf('export async function loadVerifiedMediaAssetPage')
  );
  assert.match(batchBody, /signal\?: AbortSignal/);
  assert.match(batchBody, /reconcile\(asset, undefined, undefined, signal\)/);
});

test('media job automatic retry uses a 30s/2min/5min exponential backoff', () => {
  assert.deepEqual(
    [...MEDIA_JOB_RETRY_BACKOFF_MS],
    [30 * 1000, 2 * 60 * 1000, 5 * 60 * 1000]
  );
  assert.equal(computeMediaJobRetryDelayMs(1), 30 * 1000);
  assert.equal(computeMediaJobRetryDelayMs(2), 2 * 60 * 1000);
  assert.equal(computeMediaJobRetryDelayMs(3), 5 * 60 * 1000);
  // 最后一次尝试（耗尽）不再调度下一次重试。
  assert.equal(computeMediaJobRetryDelayMs(MEDIA_MAX_JOB_ATTEMPTS), 0);
  assert.throws(
    () => computeMediaJobRetryDelayMs(0),
    (error) => error.code === 'MEDIA_ATTEMPTS_INVALID'
  );
  assert.throws(
    () => computeMediaJobRetryDelayMs(MEDIA_MAX_JOB_ATTEMPTS + 1),
    (error) => error.code === 'MEDIA_ATTEMPTS_INVALID'
  );
});

test('media object keys stay within the documented bucket namespaces', () => {
  const source = mediaSourceObjectKey('asset-1', 'mp4');
  const manifest = mediaManifestObjectKey('asset-1');
  const segment = mediaSegmentObjectKey('asset-1', 'segment-00000.ts');
  const publicKey = publicAssetObjectKey(
    'portfolio',
    'case-1',
    'random',
    'webp'
  );
  const backup = backupObjectKey('2026-07-18');

  assert.equal(source, 'media/source/asset-1/original.mp4');
  assert.equal(manifest, 'media/hls/asset-1/index.m3u8');
  assert.equal(segment, 'media/hls/asset-1/segment-00000.ts');
  assert.equal(
    mediaManifestObjectKey('asset-1', 'attempt-2'),
    'media/hls/asset-1/attempt-2/index.m3u8'
  );
  assert.equal(
    mediaSegmentObjectKey('asset-1', 'segment-00000.ts', 'attempt-2'),
    'media/hls/asset-1/attempt-2/segment-00000.ts'
  );
  assert.equal(publicKey, 'site/portfolio/case-1/random.webp');
  assert.equal(backup, 'postgres/2026-07-18/staraigc.dump');
  assert.doesNotThrow(() => assertKeyBucketClass(source, 'private-business'));
  assert.doesNotThrow(() => assertKeyBucketClass(publicKey, 'public-assets'));
  assert.doesNotThrow(() => assertKeyBucketClass(backup, 'backup'));
  assert.throws(
    () => assertKeyBucketClass(source, 'public-assets'),
    (error) => error.code === 'MEDIA_KEY_INVALID'
  );
  assert.throws(
    () => mediaSourceObjectKey('../asset', 'mp4'),
    (error) => error.code === 'MEDIA_KEY_INVALID'
  );
  assert.throws(
    () => mediaSegmentObjectKey('asset-1', 'segment.ts'),
    (error) => error.code === 'MEDIA_KEY_INVALID'
  );
  assert.throws(
    () =>
      assertKeyBucketClass(
        'attachments-evil/user/file.pdf',
        'private-business'
      ),
    (error) => error.code === 'MEDIA_KEY_INVALID'
  );
  assert.throws(
    () => assertKeyBucketClass('postgres-backup/dump.sql', 'backup'),
    (error) => error.code === 'MEDIA_KEY_INVALID'
  );
});

test('media service rejects a source key assigned to the wrong bucket', () => {
  assert.throws(
    () =>
      validateCreateProcessingMediaAssetInput({
        kind: 'video',
        bucketClass: 'public-assets',
        sourceKey: 'media/source/asset-1/original.mp4',
      }),
    (error) => error.code === 'MEDIA_KEY_INVALID'
  );
});

test('media job transitions require a live lease and bounded retry attempts', async () => {
  const mediaService = await import('../../src/modules/media/service.ts');
  assert.equal(typeof mediaService.validateMediaJobTransitionInput, 'function');
  const validateMediaJobTransitionInput =
    mediaService.validateMediaJobTransitionInput;
  const leaseExpiresAt = new Date(Date.now() + 60_000);
  assert.doesNotThrow(() =>
    validateMediaJobTransitionInput({
      from: 'pending',
      to: 'running',
      attempts: 1,
      leaseOwner: 'worker-1',
      leaseExpiresAt,
    })
  );
  assert.throws(
    () =>
      validateMediaJobTransitionInput({
        from: 'pending',
        to: 'running',
        attempts: 1,
      }),
    (error) => error.code === 'MEDIA_LEASE_REQUIRED'
  );
  assert.throws(
    () =>
      validateMediaJobTransitionInput({
        from: 'running',
        to: 'pending',
        attempts: MEDIA_MAX_JOB_ATTEMPTS,
        leaseOwner: null,
        leaseExpiresAt: null,
      }),
    (error) => error.code === 'MEDIA_RETRY_EXHAUSTED'
  );
  assert.throws(
    () =>
      validateMediaJobTransitionInput({
        from: 'running',
        to: 'failed',
      }),
    (error) => error.code === 'MEDIA_LEASE_MUST_CLEAR'
  );
});

test('upload validation enforces size, real MIME, ClamAV, and FFprobe boundaries', () => {
  assert.equal(MEDIA_UPLOAD_LIMITS.image, 50 * 1024 * 1024);
  assert.equal(MEDIA_UPLOAD_LIMITS.video, 5 * 1024 * 1024 * 1024);
  assert.doesNotThrow(() =>
    assertUploadSize('image', MEDIA_UPLOAD_LIMITS.image)
  );
  assert.throws(
    () => assertUploadSize('image', MEDIA_UPLOAD_LIMITS.image + 1),
    (error) => error.code === 'MEDIA_SIZE_LIMIT'
  );
  // media-upload-limits-v2: admin videos may reach 5 GB; anything above is
  // rejected before the business layer sees it.
  assert.doesNotThrow(() =>
    assertUploadSize('video', MEDIA_UPLOAD_LIMITS.video)
  );
  assert.throws(
    () => assertUploadSize('video', MEDIA_UPLOAD_LIMITS.video + 1),
    (error) => error.code === 'MEDIA_SIZE_LIMIT'
  );

  const pngHeader = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  assert.equal(assertDetectedMime(pngHeader, 'image/png'), 'image/png');
  assert.throws(
    () => assertDetectedMime(pngHeader, 'image/jpeg'),
    (error) => error.code === 'MEDIA_MIME_MISMATCH'
  );
  assert.throws(
    () => assertDetectedMime(Uint8Array.from([1, 2, 3]), 'image/png'),
    (error) => error.code === 'MEDIA_MIME_UNKNOWN'
  );

  assert.doesNotThrow(() => assertClamAvClean({ status: 'clean' }));
  assert.throws(
    () => assertClamAvClean({ status: 'infected', signature: 'Eicar' }),
    (error) => error.code === 'MEDIA_MALWARE_DETECTED'
  );
  assert.throws(
    () => assertClamAvClean({ status: 'unavailable' }),
    (error) => error.code === 'MEDIA_SCAN_UNAVAILABLE'
  );

  assert.doesNotThrow(() =>
    assertFfprobeVideo({
      hasVideoStream: true,
      durationSeconds: 1,
      container: 'mp4',
    })
  );
  assert.throws(
    () =>
      assertFfprobeVideo({
        hasVideoStream: false,
        durationSeconds: 1,
        container: 'mp4',
      }),
    (error) => error.code === 'MEDIA_VIDEO_STREAM_MISSING'
  );
});

test('media MIME validation strips parameters and keeps image/video kinds separate', async () => {
  const validation = await import('../../src/modules/media/validation.ts');
  const assignmentPolicy =
    await import('../../src/modules/assignments/policy.ts');

  assert.equal(
    validation.assertAllowedUploadMime('image', ' IMAGE/PNG; charset=utf-8 '),
    'image/png'
  );
  assert.equal(
    validation.assertAllowedUploadMime('video', 'video/mp4; codecs=avc1'),
    'video/mp4'
  );
  assert.throws(
    () => validation.assertAllowedUploadMime('image', 'video/mp4'),
    (error) => error.code === 'MEDIA_MIME_MISMATCH'
  );
  assert.doesNotThrow(() =>
    assignmentPolicy.assertMediaAssetMimeAllowed(
      'attachment',
      'text/plain; charset=utf-8'
    )
  );
  assert.throws(
    () =>
      assignmentPolicy.assertMediaAssetMimeAllowed(
        'video',
        'application/pdf; charset=utf-8'
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_INVALID'
  );
});

test('admin media streaming buffer is 6 GB so 5 GB videos reach business validation', async () => {
  const service = await read('src/modules/media/upload-service.ts');
  assert.match(service, /parseAdminMediaUpload/);
  assert.match(service, /maxFileBytes:\s*6 \* 1024 \* 1024 \* 1024/);
});

test('streaming temporary files clean up on size failure and success', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'staraigc-media-'));
  const failedPath = join(dir, 'failed.bin');
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.enqueue(new Uint8Array([4, 5, 6]));
      controller.close();
    },
  });
  await assert.rejects(
    streamToTemporaryFile(body, failedPath, 5),
    (error) => error.code === 'MEDIA_SIZE_LIMIT'
  );
  await assert.rejects(access(failedPath));

  const successPath = join(dir, 'success.bin');
  const successBody = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.close();
    },
  });
  assert.equal(await streamToTemporaryFile(successBody, successPath, 5), 3);
  await access(successPath);

  const cleanupPath = join(dir, 'cleanup.bin');
  await assert.rejects(
    withTemporaryMediaFile(
      async () => cleanupPath,
      async (filePath) => {
        await import('node:fs/promises').then(({ writeFile }) =>
          writeFile(filePath, 'x')
        );
        throw new Error('handler failed');
      }
    ),
    /handler failed/
  );
  await assert.rejects(access(cleanupPath));
  await rm(dir, { recursive: true, force: true });
});
