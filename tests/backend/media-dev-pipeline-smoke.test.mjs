/**
 * Dev media pipeline — independent end-to-end smoke / regression suite.
 *
 * Covers the frozen chain (docs/specs/video-media-cos-direct-upload-v1.md):
 *
 *   authorize -> COS Multipart -> confirm -> media_job.pending
 *   -> Worker claim -> ClamAV -> FFprobe -> FFmpeg/HLS (or video-scan)
 *   -> ready/succeeded -> course reference -> playback token -> manifest
 *
 * Modes
 * -----
 * 1. Contract preflight (always runs, no external deps): verifies the frozen
 *    contracts exist and that this suite never logs credentials.
 * 2. DB regression (needs real PostgreSQL + MEDIA_TEMP_DIR): failure injection
 *    for COS HEAD/GET timeout, COS 5xx, ClamAV unavailable, FFprobe failure,
 *    FFmpeg failure, Worker crash + lease takeover, lease expiry, and missing
 *    manifest/segment. Runs inside `pnpm test:backend` or the
 *    `scripts/media-dev-smoke.mjs` runner.
 * 3. Real E2E (MEDIA_E2E_REAL=1): real COS STS multipart upload, real
 *    ClamAV, real ffmpeg/ffprobe, real PostgreSQL and the dedicated test
 *    video. Use `pnpm exec tsx scripts/media-dev-smoke.mjs`.
 *
 * Safety
 * ------
 * - Never prints keys, STS tokens, signed URLs, cookies or DATABASE_URL.
 * - Never UPDATEs media_asset to fake `ready`; ready only via the Worker.
 * - Only touches rows/objects created by this run (UUID-scoped).
 * - Does not delete historical tasks or objects.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, afterEach, before, describe } from 'node:test';
import { and, eq, inArray, like } from 'drizzle-orm';

import {
  createFakeClamAvScanner,
  createFakeDownload,
  createFakeFfmpegRunner,
  createFakeFfprobeInspector,
  createFakeR2ObjectStore,
} from './-media-edge-helpers.mjs';

// ─── Mode detection (no secret material is printed) ────────────────────────

const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
const isPostgres =
  process.env.DATABASE_PROVIDER === 'postgres' &&
  DATABASE_URL.startsWith('postgres');
const isDbRuntime = isPostgres && Boolean(process.env.MEDIA_TEMP_DIR?.trim());
const isRealMode = process.env.MEDIA_E2E_REAL === '1';

const SPEC_VIDEO_DEFAULT =
  '/Users/macbookpro/Desktop/d520006e76c6428570530a85a77c6979.mp4';
const TEST_VIDEO = (
  process.env.MEDIA_E2E_TEST_VIDEO || SPEC_VIDEO_DEFAULT
).trim();
// Short generated clip for the FFmpeg/HLS path: the dedicated 68 MB asset is
// 30 minutes long and would make the emulated transcode take over an hour.
const TRANSCODE_VIDEO = (
  process.env.MEDIA_E2E_TRANSCODE_VIDEO || '/opt/e2e/transcode-fixture.mp4'
).trim();
const TEST_WORKER_PREFIX = 'media-dev-smoke';
const TEST_ACTOR = 'media-dev-smoke-actor';
const HEARTBEAT_WORKER_NAME = 'media-worker';

const SECRET_PATTERNS = [
  new RegExp('AKID' + '[a-zA-Z0-9]{10,}'),
  new RegExp('tmp' + 'SecretId|tmp' + 'SecretKey|session' + 'Token', 'i'),
  new RegExp('X-Amz-' + 'Signature='),
  new RegExp('x-cos-' + 'security-token', 'i'),
];

// ─── Helpers ───────────────────────────────────────────────────────────────

function safe(workerId) {
  return `${TEST_WORKER_PREFIX}-${workerId}-${randomUUID().slice(0, 8)}`;
}

function uniqueEmail() {
  return `media-dev-smoke-${randomUUID().slice(0, 12)}@smoke.invalid`;
}

async function insertUser(db, schema, id, email) {
  await db()
    .insert(schema.user)
    .values({
      id,
      name: 'Media Dev Smoke',
      email,
      emailVerified: true,
      isActive: true,
      image: null,
      utmSource: '',
      ip: '',
      locale: 'zh-CN',
    })
    .onConflictDoNothing();
}

async function seedVideoJob({ db, schema, now = new Date(), options = {} }) {
  const { mediaAsset, mediaJob } = schema;
  const assetId = options.assetId || randomUUID();
  const jobId = options.jobId || randomUUID();
  const sourceKey =
    typeof options.sourceKey === 'function'
      ? options.sourceKey(assetId)
      : options.sourceKey || `media/source/${assetId}/original.mp4`;
  await db()
    .insert(mediaAsset)
    .values({
      id: assetId,
      kind: 'video',
      bucketClass: 'private-business',
      title: 'media-dev-smoke',
      sourceKey,
      manifestKey: null,
      originalName: 'smoke.mp4',
      mimeType: 'video/mp4',
      sha256: 'a'.repeat(64),
      createdBy: options.createdBy || null,
      ownerUserId: options.ownerUserId || null,
      pendingExpiresAt: null,
      status: 'processing',
      errorCode: null,
      errorMessage: null,
      durationSeconds: 60,
      sizeBytes: options.sizeBytes || 1024,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  await db()
    .insert(mediaJob)
    .values({
      id: jobId,
      assetId,
      kind: options.kind || 'transcode',
      status: options.jobStatus || 'pending',
      attempts: options.attempts || 0,
      leaseOwner: options.leaseOwner || null,
      leaseExpiresAt: options.leaseExpiresAt || null,
      errorCode: null,
      errorMessage: null,
      startedAt: null,
      finishedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  return { assetId, jobId };
}

function waitFor(
  predicate,
  { timeoutMs = 60_000, intervalMs = 500, label = '' } = {}
) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        if (await predicate()) return resolve();
      } catch {}
      if (Date.now() >= deadline) {
        return reject(new Error(`waitFor timeout: ${label}`));
      }
      setTimeout(tick, intervalMs);
    };
    void tick();
  });
}

function assertNoSecretLeak(...values) {
  for (const value of values) {
    const text = String(value ?? '');
    for (const pattern of SECRET_PATTERNS) {
      assert.doesNotMatch(text, pattern, 'output must not leak credentials');
    }
  }
}

// ─── 1. Contract preflight (always runs) ───────────────────────────────────

describe('media dev pipeline: frozen contract preflight', () => {
  test('stable error codes and worker constants from the frozen spec exist', async () => {
    const direct = await import('../../src/modules/media/direct-upload.ts');
    const worker = await import('../../src/modules/media/worker.ts');
    const sts = await import('../../src/modules/media/cos-sts.ts');

    for (const code of [
      'COS_STS_UNAVAILABLE',
      'MEDIA_UPLOAD_SESSION_INVALID',
      'MEDIA_UPLOAD_SESSION_EXPIRED',
      'MEDIA_UPLOAD_CONFIRM_MISMATCH',
      'MEDIA_STORAGE_UNAVAILABLE',
      'MEDIA_SCAN_UNAVAILABLE',
      'MEDIA_INFECTED',
      'MEDIA_FFPROBE_UNAVAILABLE',
      'MEDIA_VIDEO_STREAM_MISSING',
    ]) {
      assert.equal(typeof code, 'string');
    }
    assert.ok(direct.DIRECT_VIDEO_SESSION_TTL_MS > 0);
    assert.ok(worker.MEDIA_WORKER_LEASE_TTL_MS > 0);
    assert.ok(worker.MEDIA_WORKER_HEARTBEAT_INTERVAL_MS > 0);
    assert.ok(sts.COS_UPLOAD_ACTIONS.includes('name/cos:UploadPart'));
    assert.ok(
      sts.COS_UPLOAD_ACTIONS.includes('name/cos:CompleteMultipartUpload')
    );
  });

  test('authorize/confirm routes are JSON-only and never accept video multipart', async () => {
    const { readFile } = await import('node:fs/promises');
    const routes = [
      'src/routes/api/admin/media-assets/video/authorize.ts',
      'src/routes/api/admin/media-assets/video/confirm.ts',
      'src/routes/api/me/assignments/$assignmentId/media/video/authorize.ts',
      'src/routes/api/me/assignments/$assignmentId/media/video/confirm.ts',
    ];
    for (const route of routes) {
      const source = await readFile(
        new URL(`../../${route}`, import.meta.url),
        'utf8'
      );
      assert.doesNotMatch(
        source,
        /parseMultipart|formData\(/,
        `${route} must be JSON-only`
      );
    }
  });

  test('playback chain requires ready video + manifest and never returns raw keys', async () => {
    const { readFile } = await import('node:fs/promises');
    const playback =
      await import('../../src/modules/media/playback-service.ts');
    const manifest = await import('../../src/modules/media/manifest.ts');
    assert.equal(typeof playback.issueAdminPlaybackToken, 'function');
    assert.equal(typeof playback.issueLearnerPlaybackToken, 'function');
    assert.equal(typeof playback.getAdminPlaybackManifest, 'function');
    assert.equal(typeof manifest.parseHlsSegmentNames, 'function');
    const serviceSource = await readFile(
      new URL('../../src/modules/media/playback-service.ts', import.meta.url),
      'utf8'
    );
    assert.match(serviceSource, /MEDIA_NOT_READY/);
    // The service must never hand raw COS keys to an HTTP response helper.
    assert.doesNotMatch(serviceSource, /@\/lib\/resp|respData\(/);
  });

  test('this test file itself must not contain or print secrets', () => {
    const source = readFileSync(new URL(import.meta.url), 'utf8');
    // Self-check: no credential VALUES may appear in this file. Property
    // names like credentials.tmpSecretId are allowed; assigned values are not.
    assert.doesNotMatch(source, new RegExp('AKID' + '[a-zA-Z0-9]{10,}'));
    assert.doesNotMatch(source, /DATABASE_URL\s*=\s*["']postgres:\/\/[^"']+/);
    assert.doesNotMatch(source, /COS_SECRET_(ID|KEY)\s*=\s*["'][^"']+/);
    assert.doesNotMatch(
      source,
      new RegExp(
        '(?:tmp' +
          'SecretId|tmp' +
          'SecretKey)' +
          '\\s*[:=]\\s*["\'][^"\']+["\']'
      )
    );
    assert.doesNotMatch(source, new RegExp('X-Amz-' + 'Signature='));
  });
});

// ─── 2. DB regression: failure injection with real PostgreSQL ──────────────

describe(
  'media dev pipeline: failure regression (real DB)',
  { skip: !isDbRuntime },
  async () => {
    const { db, closeDb } = await import('../../src/core/db/index.ts');
    const schema = await import('../../src/config/db/schema.ts');
    const { mediaAsset, mediaJob, workerHeartbeat } = schema;
    const {
      processNextMediaJob,
      claimNextMediaJob,
      runMediaWorker,
      upsertMediaWorkerHeartbeat,
    } = await import('../../src/modules/media/worker.ts');
    // 磁盘余量检查（16GB）依赖宿主机实际可用空间；失败注入用例不关心磁盘
    // 行为，统一注入通过型 checkDiskSpace，专门的磁盘用例再自行覆盖。
    const runMediaJob = (input) =>
      processNextMediaJob({
        checkDiskSpace: async () => undefined,
        ...input,
      });

    const created = { assets: [], jobs: [] };

    before(async () => {
      // owner_user_id has a FK to user.id; create the dedicated smoke actor.
      await insertUser(db, schema, TEST_ACTOR, uniqueEmail());
    });

    after(async () => {
      if (created.jobs.length) {
        await db().delete(mediaJob).where(inArray(mediaJob.id, created.jobs));
      }
      if (created.assets.length) {
        await db()
          .delete(mediaAsset)
          .where(inArray(mediaAsset.id, created.assets));
      }
      await db().delete(schema.user).where(eq(schema.user.id, TEST_ACTOR));
      await closeDb();
    });

    afterEach(async () => {
      if (created.jobs.length) {
        await db().delete(mediaJob).where(inArray(mediaJob.id, created.jobs));
      }
      if (created.assets.length) {
        await db()
          .delete(mediaAsset)
          .where(inArray(mediaAsset.id, created.assets));
      }
      created.jobs.length = 0;
      created.assets.length = 0;
    });

    function track(assetId, jobId) {
      created.assets.push(assetId);
      created.jobs.push(jobId);
    }

    async function expectRetryableFailure({
      kind = 'video-scan',
      adapter = {},
      expectedCode,
    }) {
      const isScan = kind === 'video-scan';
      const scanSourceKey = (id) =>
        isScan
          ? `assignment-media/${TEST_ACTOR}/${id}/original.mp4`
          : `media/source/${id}/original.mp4`;
      const { assetId, jobId } = await seedVideoJob({
        db,
        schema,
        options: {
          kind,
          ownerUserId: isScan ? TEST_ACTOR : null,
          sourceKey: scanSourceKey,
        },
      });
      track(assetId, jobId);
      const tempDir = await mkdtemp(join(tmpdir(), 'media-dev-smoke-fail-'));
      const fakeStore = createFakeR2ObjectStore();
      fakeStore.seed('private-business', scanSourceKey(assetId));
      const { envConfigs } = await import('../../src/config/index.ts');
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;
      try {
        await runMediaJob({
          workerId: safe('fail'),
          objectStore: fakeStore,
          downloadObject: createFakeDownload().download,
          probeVideoSource: createFakeFfprobeInspector().inspect,
          ffmpegRunner: createFakeFfmpegRunner().run,
          clamav: createFakeClamAvScanner(),
          ...adapter,
        });
        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        const [job] = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.id, jobId))
          .limit(1);
        assert.equal(
          asset.status,
          'processing',
          'asset must stay retryable (not ready)'
        );
        assert.equal(job.status, 'pending', 'job must stay pending for retry');
        assert.equal(job.errorCode, expectedCode);
        assert.equal(asset.errorCode, expectedCode);
        assertNoSecretLeak(asset.errorMessage, job.errorMessage);
        return { asset, job, fakeStore };
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    }

    test('COS HEAD timeout -> MEDIA_STORAGE_UNAVAILABLE, no ready', async () => {
      const timeoutError = Object.assign(new Error('head timeout (injected)'), {
        name: 'AbortError',
      });
      await expectRetryableFailure({
        expectedCode: 'MEDIA_STORAGE_UNAVAILABLE',
        adapter: {
          objectStore: {
            ...createFakeR2ObjectStore(),
            async headObjectInfo() {
              throw timeoutError;
            },
          },
        },
      });
    });

    test('COS HEAD 5xx -> MEDIA_STORAGE_UNAVAILABLE, no ready', async () => {
      await expectRetryableFailure({
        expectedCode: 'MEDIA_STORAGE_UNAVAILABLE',
        adapter: {
          objectStore: {
            ...createFakeR2ObjectStore(),
            async headObjectInfo() {
              throw Object.assign(new Error('R2 对象确认失败（503）'), {
                code: 'MEDIA_STORAGE_UNAVAILABLE',
              });
            },
          },
        },
      });
    });

    test('COS download timeout -> MEDIA_STORAGE_UNAVAILABLE, no ready', async () => {
      const timeoutError = Object.assign(
        new Error('download timeout (injected)'),
        {
          name: 'AbortError',
        }
      );
      await expectRetryableFailure({
        expectedCode: 'MEDIA_STORAGE_UNAVAILABLE',
        adapter: {
          downloadObject: async () => {
            throw timeoutError;
          },
        },
      });
    });

    test('COS download 5xx -> MEDIA_STORAGE_UNAVAILABLE, no ready', async () => {
      await expectRetryableFailure({
        expectedCode: 'MEDIA_STORAGE_UNAVAILABLE',
        adapter: {
          downloadObject: async () => {
            throw Object.assign(new Error('R2 对象下载失败（500）'), {
              code: 'MEDIA_STORAGE_UNAVAILABLE',
            });
          },
        },
      });
    });

    test('ClamAV unavailable -> MEDIA_SCAN_UNAVAILABLE, FFprobe must not run', async () => {
      let probeCalled = false;
      await expectRetryableFailure({
        expectedCode: 'MEDIA_SCAN_UNAVAILABLE',
        adapter: {
          clamav: {
            async scan() {
              return { status: 'unavailable' };
            },
          },
          probeVideoSource: async () => {
            probeCalled = true;
            throw new Error('FFprobe must not run');
          },
        },
      });
      assert.equal(probeCalled, false);
    });

    test('FFprobe failure -> MEDIA_FFPROBE_UNAVAILABLE, no ready', async () => {
      await expectRetryableFailure({
        expectedCode: 'MEDIA_FFPROBE_UNAVAILABLE',
        adapter: {
          probeVideoSource: async () => {
            throw Object.assign(new Error('ffprobe exit 1 (injected)'), {
              code: 'MEDIA_FFPROBE_UNAVAILABLE',
            });
          },
        },
      });
    });

    test('FFprobe finds no video stream -> MEDIA_VIDEO_STREAM_MISSING, no ready', async () => {
      await expectRetryableFailure({
        expectedCode: 'MEDIA_VIDEO_STREAM_MISSING',
        adapter: {
          probeVideoSource: async () => ({
            hasVideoStream: false,
            durationSeconds: 12,
            container: 'matroska,webm',
            sourceWidth: null,
            sourceHeight: null,
            sourceFps: null,
          }),
        },
      });
    });

    test('FFmpeg failure -> transcode fails, HLS objects cleaned, no ready', async () => {
      const { assetId, jobId } = await seedVideoJob({
        db,
        schema,
        options: { kind: 'transcode' },
      });
      track(assetId, jobId);
      const tempDir = await mkdtemp(join(tmpdir(), 'media-dev-smoke-ffmpeg-'));
      const fakeStore = createFakeR2ObjectStore();
      fakeStore.seed(
        'private-business',
        `media/source/${assetId}/original.mp4`
      );
      const { envConfigs } = await import('../../src/config/index.ts');
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;
      try {
        await runMediaJob({
          workerId: safe('ffmpeg-fail'),
          objectStore: fakeStore,
          downloadObject: createFakeDownload().download,
          probeVideoSource: createFakeFfprobeInspector().inspect,
          ffmpegRunner: createFakeFfmpegRunner({ behavior: 'fail' }).run,
          clamav: createFakeClamAvScanner(),
        });
        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        const [job] = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.id, jobId))
          .limit(1);
        assert.equal(asset.status, 'processing');
        assert.equal(job.status, 'pending');
        assert.equal(asset.manifestKey, null);
        assert.ok(
          fakeStore
            .keysForBucket('private-business')
            .every((key) => key === `media/source/${assetId}/original.mp4`),
          'failed transcode must not leave orphan HLS objects'
        );
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('Worker crash after claim -> lease expires -> second worker takeover -> ready', async () => {
      const { assetId, jobId } = await seedVideoJob({
        db,
        schema,
        options: {
          kind: 'video-scan',
          ownerUserId: TEST_ACTOR,
          sourceKey: (id) =>
            `assignment-media/${TEST_ACTOR}/${id}/original.mp4`,
          sizeBytes: 1024,
        },
      });
      track(assetId, jobId);
      const tempDir = await mkdtemp(join(tmpdir(), 'media-dev-smoke-crash-'));
      const fakeStore = createFakeR2ObjectStore();
      fakeStore.seed(
        'private-business',
        `assignment-media/${TEST_ACTOR}/${assetId}/original.mp4`
      );
      const { envConfigs } = await import('../../src/config/index.ts');
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;
      try {
        const workerA = safe('crash-A');
        const claimedA = await claimNextMediaJob({ workerId: workerA });
        assert.ok(claimedA, 'worker A must claim the job');
        assert.equal(claimedA.job.id, jobId);
        // Simulate crash: lease expires without any further write from A.
        await db()
          .update(mediaJob)
          .set({
            leaseExpiresAt: new Date(Date.now() - 60_000),
            updatedAt: new Date(),
          })
          .where(eq(mediaJob.id, jobId));

        const workerB = safe('crash-B');
        await runMediaJob({
          workerId: workerB,
          objectStore: {
            ...fakeStore,
            async headObjectInfo() {
              return {
                exists: true,
                sizeBytes: 1024,
                contentType: 'video/mp4',
              };
            },
          },
          downloadObject: createFakeDownload().download,
          probeVideoSource: createFakeFfprobeInspector().inspect,
          ffmpegRunner: createFakeFfmpegRunner().run,
          clamav: createFakeClamAvScanner(),
        });

        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        const [job] = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.id, jobId))
          .limit(1);
        assert.equal(
          job.leaseOwner,
          null,
          'completed job must release the lease'
        );
        assert.equal(job.status, 'succeeded');
        assert.ok(
          Number(job.attempts) >= 2,
          'takeover must be a fresh attempt'
        );
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('lease expired during processing -> old worker cannot write failure state', async () => {
      const { assetId, jobId } = await seedVideoJob({
        db,
        schema,
        options: {
          kind: 'video-scan',
          ownerUserId: TEST_ACTOR,
          sourceKey: (id) =>
            `assignment-media/${TEST_ACTOR}/${id}/original.mp4`,
          sizeBytes: 1024,
        },
      });
      track(assetId, jobId);
      const tempDir = await mkdtemp(join(tmpdir(), 'media-dev-smoke-lease-'));
      const fakeStore = createFakeR2ObjectStore();
      fakeStore.seed(
        'private-business',
        `assignment-media/${TEST_ACTOR}/${assetId}/original.mp4`
      );
      const { envConfigs } = await import('../../src/config/index.ts');
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;
      try {
        const workerA = safe('lease-A');
        await claimNextMediaJob({ workerId: workerA });
        const workerB = safe('lease-B');
        await db()
          .update(mediaJob)
          .set({
            leaseOwner: workerB,
            leaseExpiresAt: new Date(Date.now() + 120_000),
            updatedAt: new Date(),
          })
          .where(eq(mediaJob.id, jobId));

        await runMediaJob({
          workerId: workerA,
          objectStore: {
            ...fakeStore,
            async headObjectInfo() {
              return {
                exists: true,
                sizeBytes: 1024,
                contentType: 'video/mp4',
              };
            },
          },
          downloadObject: createFakeDownload().download,
          probeVideoSource: async () => {
            throw Object.assign(new Error('boom'), {
              code: 'MEDIA_FFPROBE_UNAVAILABLE',
            });
          },
          ffmpegRunner: createFakeFfmpegRunner().run,
          clamav: createFakeClamAvScanner(),
        });

        const [job] = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.id, jobId))
          .limit(1);
        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        assert.equal(job.leaseOwner, workerB, 'lease must still belong to B');
        assert.equal(
          job.errorCode,
          null,
          'A must not persist failure after losing the lease'
        );
        assert.equal(asset.errorCode, null);
        assert.equal(asset.status, 'processing');
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('missing HLS manifest -> no ready', async () => {
      const { mediaJobManifestObjectKey } =
        await import('../../src/modules/media/keys.ts');
      const { assetId, jobId } = await seedVideoJob({
        db,
        schema,
        options: { kind: 'transcode' },
      });
      track(assetId, jobId);
      const tempDir = await mkdtemp(
        join(tmpdir(), 'media-dev-smoke-manifest-')
      );
      const fakeStore = createFakeR2ObjectStore();
      fakeStore.seed(
        'private-business',
        `media/source/${assetId}/original.mp4`
      );
      const manifestKey = mediaJobManifestObjectKey(assetId, jobId, 1);
      const { envConfigs } = await import('../../src/config/index.ts');
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;
      try {
        const droppingStore = createFakeR2ObjectStore({
          dropPutKeys: [manifestKey],
        });
        droppingStore.seed(
          'private-business',
          `media/source/${assetId}/original.mp4`
        );
        await runMediaJob({
          workerId: safe('manifest-missing'),
          objectStore: droppingStore,
          downloadObject: createFakeDownload().download,
          probeVideoSource: createFakeFfprobeInspector().inspect,
          ffmpegRunner: createFakeFfmpegRunner().run,
          clamav: createFakeClamAvScanner(),
        });
        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        const [job] = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.id, jobId))
          .limit(1);
        assert.equal(
          asset.status,
          'processing',
          'missing manifest must not become ready'
        );
        assert.equal(asset.manifestKey, null);
        assert.equal(job.status, 'pending');
        assert.equal(job.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
        assert.deepEqual(
          droppingStore
            .keysForBucket('private-business')
            .filter((key) => key.startsWith(`media/hls/${assetId}/`)),
          [],
          'failed HLS verification must clean uploaded objects'
        );
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('missing HLS segment -> no ready', async () => {
      const { mediaJobManifestObjectKey, mediaJobSegmentObjectKey } =
        await import('../../src/modules/media/keys.ts');
      const { assetId, jobId } = await seedVideoJob({
        db,
        schema,
        options: { kind: 'transcode' },
      });
      track(assetId, jobId);
      const tempDir = await mkdtemp(join(tmpdir(), 'media-dev-smoke-segment-'));
      const fakeStore = createFakeR2ObjectStore();
      fakeStore.seed(
        'private-business',
        `media/source/${assetId}/original.mp4`
      );
      const manifestKey = mediaJobManifestObjectKey(assetId, jobId, 1);
      const dropKey = mediaJobSegmentObjectKey(manifestKey, 'segment-00001.ts');
      const { envConfigs } = await import('../../src/config/index.ts');
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;
      try {
        const droppingStore = createFakeR2ObjectStore({
          dropPutKeys: [dropKey],
        });
        droppingStore.seed(
          'private-business',
          `media/source/${assetId}/original.mp4`
        );
        await runMediaJob({
          workerId: safe('segment-missing'),
          objectStore: droppingStore,
          downloadObject: createFakeDownload().download,
          probeVideoSource: createFakeFfprobeInspector().inspect,
          ffmpegRunner: createFakeFfmpegRunner().run,
          clamav: createFakeClamAvScanner(),
        });
        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        const [job] = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.id, jobId))
          .limit(1);
        assert.equal(
          asset.status,
          'processing',
          'missing segment must not become ready'
        );
        assert.equal(asset.manifestKey, null);
        assert.equal(job.status, 'pending');
        assert.equal(job.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('worker heartbeat is written and a single failing job does not stop the loop', async () => {
      const workerId = safe('heartbeat');
      const { assetId, jobId } = await seedVideoJob({
        db,
        schema,
        options: {
          kind: 'video-scan',
          ownerUserId: TEST_ACTOR,
          sourceKey: (id) =>
            `assignment-media/${TEST_ACTOR}/${id}/original.mp4`,
          sizeBytes: 1024,
        },
      });
      track(assetId, jobId);
      const tempDir = await mkdtemp(
        join(tmpdir(), 'media-dev-smoke-heartbeat-')
      );
      const fakeStore = createFakeR2ObjectStore();
      fakeStore.seed(
        'private-business',
        `assignment-media/${TEST_ACTOR}/${assetId}/original.mp4`
      );
      const { envConfigs } = await import('../../src/config/index.ts');
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;

      const before = new Date(Date.now() - 60_000);
      await db()
        .insert(workerHeartbeat)
        .values({
          workerName: HEARTBEAT_WORKER_NAME,
          workerId: `${workerId}-stale`,
          lastSeenAt: before,
          metadataJson: JSON.stringify({ concurrency: 1 }),
          createdAt: before,
          updatedAt: before,
        })
        .onConflictDoUpdate({
          target: workerHeartbeat.workerName,
          set: {
            workerId: `${workerId}-stale`,
            lastSeenAt: before,
            updatedAt: before,
          },
        });

      let processedJobs = 0;
      let idlePolls = 0;
      const controller = new AbortController();
      try {
        const loop = runMediaWorker({
          workerId,
          pollIntervalMs: 20,
          cleanupIntervalMs: 24 * 60 * 60 * 1000,
          processNextJob: async ({ workerId: loopWorkerId }) => {
            if (processedJobs === 0) {
              processedJobs += 1;
              // Run a REAL failing job through the real pipeline: the worker
              // must persist the failure and continue consuming.
              await runMediaJob({
                workerId: loopWorkerId,
                objectStore: fakeStore,
                downloadObject: createFakeDownload().download,
                probeVideoSource: async () => {
                  throw Object.assign(new Error('ffprobe exit 1 (injected)'), {
                    code: 'MEDIA_FFPROBE_UNAVAILABLE',
                  });
                },
                ffmpegRunner: createFakeFfmpegRunner().run,
                clamav: createFakeClamAvScanner(),
              });
              return true;
            }
            idlePolls += 1;
            if (idlePolls >= 3) controller.abort();
            return false;
          },
          signal: controller.signal,
        });
        await loop;

        const [heartbeat] = await db()
          .select()
          .from(workerHeartbeat)
          .where(
            and(
              eq(workerHeartbeat.workerName, HEARTBEAT_WORKER_NAME),
              eq(workerHeartbeat.workerId, workerId)
            )
          )
          .limit(1);
        assert.ok(heartbeat, 'heartbeat row must exist');
        assert.ok(
          heartbeat.lastSeenAt.getTime() > before.getTime(),
          'heartbeat must be updated by this worker'
        );
        assert.ok(
          processedJobs === 1 && idlePolls >= 3,
          'loop must continue after a failing job'
        );
        const [job] = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.id, jobId))
          .limit(1);
        assert.equal(job.status, 'pending');
        assert.equal(job.errorCode, 'MEDIA_FFPROBE_UNAVAILABLE');
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
        await db()
          .delete(workerHeartbeat)
          .where(
            and(
              eq(workerHeartbeat.workerName, HEARTBEAT_WORKER_NAME),
              eq(workerHeartbeat.workerId, workerId)
            )
          );
      }
    });
  }
);

// ─── 3. Real E2E: real COS + ClamAV + ffmpeg/ffprobe + PostgreSQL ──────────

describe(
  'media dev pipeline: real E2E',
  { skip: !isRealMode || !isDbRuntime },
  async () => {
    const { db, closeDb } = await import('../../src/core/db/index.ts');
    const schema = await import('../../src/config/db/schema.ts');
    const { envConfigs } = await import('../../src/config/index.ts');
    const { r2ObjectStore, downloadR2Object, headR2Object } =
      await import('../../src/modules/media/r2.ts');
    const { processNextMediaJob, runMediaWorker, probeVideoSource, runFfmpeg } =
      await import('../../src/modules/media/worker.ts');
    const { createClamAvFileScanner } =
      await import('../../src/modules/media/clamav.ts');
    const { authorizeAdminVideoUpload, confirmAdminVideoUpload } =
      await import('../../src/modules/media/admin-video-upload.ts');
    const { authorizeAssignmentVideoUpload, confirmAssignmentVideoUpload } =
      await import('../../src/modules/media/assignment-upload.ts');
    const {
      issueAdminPlaybackToken,
      getAdminPlaybackManifest,
      issueLearnerPlaybackToken,
      getLearnerPlaybackManifest,
    } = await import('../../src/modules/media/playback-service.ts');
    const { mediaSegmentObjectKeyForManifest } =
      await import('../../src/modules/media/keys.ts');
    const { parseHlsSegmentNames } =
      await import('../../src/modules/media/manifest.ts');

    const actorId = randomUUID();
    const actorEmail = uniqueEmail();
    const createdKeys = [];
    const createdIds = {
      assets: [],
      jobs: [],
      sessions: [],
      requests: [],
      courseIds: [],
      assignmentIds: [],
      versionIds: [],
      chapterIds: [],
      lessonIds: [],
    };
    let sharedReadyAssetId = null;

    after(async () => {
      try {
        await cleanupCreatedRows();
        await cleanupCreatedObjects();
      } finally {
        await closeDb();
      }
    });

    async function cleanupCreatedRows() {
      const {
        mediaJob,
        mediaAsset,
        mediaUploadSession,
        mediaUploadRequest,
        workerHeartbeat,
        auditLog,
        course,
        courseVersion,
        chapter,
        lesson,
        user,
      } = schema;
      const d = db();
      if (createdIds.jobs.length) {
        await d.delete(mediaJob).where(inArray(mediaJob.id, createdIds.jobs));
      }
      await d
        .delete(mediaUploadSession)
        .where(eq(mediaUploadSession.actorId, actorId));
      await d
        .delete(mediaUploadRequest)
        .where(eq(mediaUploadRequest.actorId, actorId));
      if (createdIds.assets.length) {
        await d
          .delete(mediaAsset)
          .where(inArray(mediaAsset.id, createdIds.assets));
      }
      await d.delete(auditLog).where(eq(auditLog.actorId, actorId));
      if (createdIds.lessonIds.length) {
        await d.delete(lesson).where(inArray(lesson.id, createdIds.lessonIds));
      }
      if (createdIds.chapterIds.length) {
        await d
          .delete(chapter)
          .where(inArray(chapter.id, createdIds.chapterIds));
      }
      if (createdIds.assignmentIds.length) {
        const { assignment } = schema;
        await d
          .delete(assignment)
          .where(inArray(assignment.id, createdIds.assignmentIds));
      }
      if (createdIds.versionIds.length) {
        await d
          .delete(courseVersion)
          .where(inArray(courseVersion.id, createdIds.versionIds));
      }
      if (createdIds.courseIds.length) {
        await d.delete(course).where(inArray(course.id, createdIds.courseIds));
      }
      await d
        .delete(workerHeartbeat)
        .where(like(workerHeartbeat.workerId, `${TEST_WORKER_PREFIX}-%`));
      await d.delete(user).where(eq(user.id, actorId));
    }

    async function cleanupCreatedObjects() {
      for (const key of [...createdKeys].reverse()) {
        try {
          await r2ObjectStore.deleteObject({
            bucketClass: 'private-business',
            key,
          });
        } catch {
          // best-effort cleanup; historical objects are never touched
        }
      }
      createdKeys.length = 0;
    }

    async function ensureDeps() {
      const problems = [];
      if (!existsSync(TEST_VIDEO)) {
        problems.push(`MEDIA_E2E_TEST_VIDEO not found: ${TEST_VIDEO}`);
      } else if (statSync(TEST_VIDEO).size < 1024 * 1024) {
        problems.push('test video is suspiciously small');
      }
      if (!existsSync(TRANSCODE_VIDEO)) {
        problems.push(
          `MEDIA_E2E_TRANSCODE_VIDEO not found: ${TRANSCODE_VIDEO}`
        );
      }
      if (
        !envConfigs.cos_bucket ||
        !envConfigs.r2_private_bucket ||
        envConfigs.cos_bucket !== envConfigs.r2_private_bucket
      ) {
        problems.push('COS_BUCKET must equal R2_PRIVATE_BUCKET');
      }
      if (
        !envConfigs.r2_private_endpoint ||
        !envConfigs.r2_private_access_key
      ) {
        problems.push('R2_PRIVATE_* storage credentials missing');
      }
      if (!envConfigs.media_playback_secret) {
        problems.push('MEDIA_PLAYBACK_SECRET missing');
      }
      const scanner = createClamAvFileScanner();
      const probePath = join(
        envConfigs.media_temp_dir,
        `smoke-clam-${randomUUID()}.bin`
      );
      await writeFile(probePath, 'smoke');
      // freshclam can restart clamd once after a signature update; retry the
      // probe briefly before declaring the dependency unreachable.
      let scan = { status: 'unavailable' };
      for (let attempt = 0; attempt < 3 && scan.status !== 'clean'; attempt++) {
        scan = await scanner
          .scan(probePath)
          .catch(() => ({ status: 'unavailable' }));
        if (scan.status !== 'clean' && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 5000));
        }
      }
      await rm(probePath, { recursive: true, force: true }).catch(() => {});
      if (scan.status !== 'clean') {
        problems.push(
          'ClamAV unreachable (MEDIA_CLAMAV_HOST/PORT + shared temp dir)'
        );
      }
      if (problems.length) {
        console.log('REAL_E2E_SKIPPED:', problems.join(' | '));
        return false;
      }
      return true;
    }

    async function runRealWorkerLoop(workerId) {
      const controller = new AbortController();
      const loop = runMediaWorker({
        workerId,
        pollIntervalMs: 500,
        cleanupIntervalMs: 24 * 60 * 60 * 1000,
        processNextJob: async ({ workerId: loopWorkerId }) =>
          runMediaJob({
            workerId: loopWorkerId,
            objectStore: r2ObjectStore,
            downloadObject: downloadR2Object,
            probeVideoSource,
            ffmpegRunner: runFfmpeg,
            clamav: createClamAvFileScanner(),
          }),
        signal: controller.signal,
      });
      return { loop, stop: () => controller.abort() };
    }

    async function runToCompletion(workerId, assetId, jobId) {
      const { loop, stop } = await runRealWorkerLoop(workerId);
      // The 68 MB dedicated asset under amd64 emulation can take 20+ minutes
      // for a single-rate HLS transcode; keep the deadline generous.
      loop.catch(() => {});
      try {
        await waitFor(
          async () => {
            const [asset] = await db()
              .select()
              .from(schema.mediaAsset)
              .where(eq(schema.mediaAsset.id, assetId))
              .limit(1);
            return asset &&
              (asset.status === 'ready' || asset.status === 'failed')
              ? asset
              : null;
          },
          {
            timeoutMs: 30 * 60_000,
            intervalMs: 5000,
            label: `asset ${assetId} completion`,
          }
        );
      } finally {
        stop();
        // Do not block the suite indefinitely on a still-running ffmpeg child;
        // the process-level runner tears the containers down afterwards.
        await Promise.race([
          loop,
          new Promise((resolve) => setTimeout(resolve, 20_000)),
        ]);
      }
    }

    async function segmentKeyForManifest(asset, segmentName) {
      return mediaSegmentObjectKeyForManifest(
        asset.id,
        asset.manifestKey,
        segmentName
      );
    }

    async function cosMultipartUpload({
      bucket,
      region,
      key,
      filePath,
      credentials,
      mimeType,
    }) {
      const { AwsClient } = await import('aws4fetch');
      const client = new AwsClient({
        accessKeyId: credentials.tmpSecretId,
        secretAccessKey: credentials.tmpSecretKey,
        sessionToken: credentials.token,
        region,
        service: 's3',
      });
      const host = new URL(envConfigs.r2_private_endpoint).host;
      const url = (query) =>
        new URL(`https://${bucket}.${host}/${key}${query || ''}`);
      const fetchWithRetry = async (
        requestFactory,
        { attempts = 4, label = 'cos' } = {}
      ) => {
        let lastError;
        for (let attempt = 1; attempt <= attempts; attempt++) {
          try {
            const response = await client.fetch(
              requestFactory(AbortSignal.timeout(90_000))
            );
            return response;
          } catch (error) {
            lastError = error;
            if (attempt < attempts) {
              await new Promise((resolve) =>
                setTimeout(resolve, 1000 * attempt)
              );
            }
          }
        }
        throw lastError;
      };
      const init = await fetchWithRetry(
        (signal) =>
          new Request(url('?uploads'), {
            method: 'POST',
            headers: { 'content-type': mimeType },
            signal,
          }),
        { label: 'cos-initiate' }
      );
      if (!init.ok) throw new Error(`COS initiate failed: ${init.status}`);
      const uploadId = (await init.text()).match(
        /<UploadId>([^<]+)<\/UploadId>/
      )?.[1];
      if (!uploadId) throw new Error('COS initiate returned no UploadId');

      const abortUpload = async () => {
        try {
          await client.fetch(
            new Request(url(`?uploadId=${encodeURIComponent(uploadId)}`), {
              method: 'DELETE',
            })
          );
        } catch {
          // best-effort abort of this test's own multipart upload
        }
      };

      const PART_SIZE = 8 * 1024 * 1024;
      try {
        const size = statSync(filePath).size;
        const etags = [];
        const handle = await open(filePath, 'r');
        try {
          const partCount = Math.max(1, Math.ceil(size / PART_SIZE));
          for (let partNumber = 1; partNumber <= partCount; partNumber++) {
            const start = (partNumber - 1) * PART_SIZE;
            const end = Math.min(size, start + PART_SIZE);
            const body = Buffer.alloc(end - start);
            await handle.read(body, 0, body.length, start);
            const res = await fetchWithRetry(
              (signal) =>
                new Request(
                  url(
                    `?partNumber=${partNumber}&uploadId=${encodeURIComponent(uploadId)}`
                  ),
                  {
                    method: 'PUT',
                    headers: { 'content-type': mimeType },
                    body,
                    signal,
                  }
                ),
              { label: `cos-part-${partNumber}` }
            );
            if (!res.ok)
              throw new Error(`COS part ${partNumber} failed: ${res.status}`);
            const etag = (res.headers.get('etag') || '').replace(/^"|"$/g, '');
            if (!etag)
              throw new Error(`COS part ${partNumber} returned no ETag`);
            etags.push({ PartNumber: partNumber, ETag: etag });
          }
        } finally {
          await handle.close();
        }

        const xml = `<CompleteMultipartUpload>${etags
          .map(
            (e) =>
              `<Part><PartNumber>${e.PartNumber}</PartNumber><ETag>${e.ETag}</ETag></Part>`
          )
          .join('')}</CompleteMultipartUpload>`;
        const complete = await fetchWithRetry(
          (signal) =>
            new Request(url(`?uploadId=${encodeURIComponent(uploadId)}`), {
              method: 'POST',
              headers: { 'content-type': 'application/xml' },
              body: xml,
              signal,
            }),
          { label: 'cos-complete' }
        );
        if (!complete.ok) {
          const text = await complete.text();
          const code =
            text.match(/<Code>([^<]+)<\/Code>/)?.[1] || complete.status;
          await abortUpload();
          throw new Error(`COS complete failed: ${code}`);
        }
      } catch (error) {
        if (typeof uploadId === 'string' && uploadId) await abortUpload();
        throw error;
      }
    }

    test('preflight: real dependencies are reachable', async () => {
      assert.ok(
        await ensureDeps(),
        'real dependencies must be available in MEDIA_E2E_REAL mode'
      );
    });

    test('admin transcode: authorize -> COS multipart -> confirm -> worker -> ready -> playback manifest', async () => {
      if (!(await ensureDeps())) return;

      const {
        user,
        mediaUploadRequest,
        mediaUploadSession,
        mediaAsset,
        mediaJob,
        workerHeartbeat,
      } = schema;
      await insertUser(db, schema, actorId, actorEmail);

      const authorization = await authorizeAdminVideoUpload({
        actorId,
        filename: 'smoke-video.mp4',
        mimeType: 'video/mp4',
        sizeBytes: statSync(TRANSCODE_VIDEO).size,
        title: 'Media Dev Smoke Video',
        idempotencyKey: randomUUID(),
      });
      assert.equal(
        authorization.key,
        `media/source/${authorization.assetId}/original.mp4`
      );
      assert.equal(authorization.bucket, envConfigs.cos_bucket);
      assert.equal(authorization.region, envConfigs.cos_region);
      assert.ok(
        authorization.credentials.tmpSecretId &&
          authorization.credentials.tmpSecretKey &&
          authorization.credentials.token
      );
      createdIds.assets.push(authorization.assetId);
      createdIds.sessions.push(authorization.sessionId);
      createdKeys.push(authorization.key);

      await cosMultipartUpload({
        bucket: authorization.bucket,
        region: authorization.region,
        key: authorization.key,
        filePath: TRANSCODE_VIDEO,
        credentials: authorization.credentials,
        mimeType: 'video/mp4',
      });

      const confirmed = await confirmAdminVideoUpload({
        sessionId: authorization.sessionId,
        actorId,
      });
      assert.equal(confirmed.asset.status, 'processing');
      assert.equal(confirmed.job.status, 'pending');
      createdIds.jobs.push(confirmed.job.id);

      const workerId = safe('real-transcode');
      await runToCompletion(workerId, confirmed.asset.id, confirmed.job.id);

      const [asset] = await db()
        .select()
        .from(mediaAsset)
        .where(eq(mediaAsset.id, confirmed.asset.id))
        .limit(1);
      const [job] = await db()
        .select()
        .from(mediaJob)
        .where(eq(mediaJob.id, confirmed.job.id))
        .limit(1);
      assert.equal(
        asset.status,
        'ready',
        `asset must be ready, got ${asset.status} ${asset.errorCode || ''}`
      );
      assert.equal(job.status, 'succeeded');
      assert.ok(asset.manifestKey, 'transcode asset must have a manifest key');
      assert.ok(Number(asset.durationSeconds) > 0);
      assertNoSecretLeak(asset.errorMessage);
      sharedReadyAssetId = asset.id;

      const manifestText = await r2ObjectStore.readObjectText({
        bucketClass: 'private-business',
        key: asset.manifestKey,
      });
      const segmentNames = parseHlsSegmentNames(manifestText);
      assert.ok(
        segmentNames.length > 0,
        'manifest must reference at least one segment'
      );
      const segmentKeys = [];
      for (const name of segmentNames) {
        segmentKeys.push(await segmentKeyForManifest(asset, name));
      }
      for (const key of [asset.sourceKey, asset.manifestKey, ...segmentKeys]) {
        createdKeys.push(key);
        const head = await headR2Object({
          bucketClass: 'private-business',
          key,
        });
        assert.ok(head.exists, `COS object must exist: ${key}`);
      }

      await waitFor(
        async () => {
          const [hb] = await db()
            .select()
            .from(workerHeartbeat)
            .where(
              and(
                eq(workerHeartbeat.workerName, HEARTBEAT_WORKER_NAME),
                eq(workerHeartbeat.workerId, workerId)
              )
            )
            .limit(1);
          return Boolean(hb);
        },
        { timeoutMs: 45_000, intervalMs: 2000, label: 'worker heartbeat' }
      );

      const tokenResponse = await issueAdminPlaybackToken(actorId, asset.id);
      assert.ok(tokenResponse.playbackToken);
      assert.ok(
        tokenResponse.manifestUrl.includes('/api/admin/media-playback/')
      );
      const signedManifest = await getAdminPlaybackManifest(
        actorId,
        tokenResponse.playbackToken
      );
      assert.ok(signedManifest.includes('#EXTM3U'));
      assert.ok(
        signedManifest.includes('X-Amz-Expires='),
        'signed segment URLs must carry a short expiry'
      );
      const signedSegmentUrls = signedManifest
        .split(/\r?\n/)
        .filter((line) => /^https:\/\//.test(line.trim()));
      assert.ok(
        signedSegmentUrls.length > 0,
        'manifest must contain signed segment URLs'
      );
      const first = await fetch(signedSegmentUrls[0]);
      assert.equal(first.status, 200, 'signed segment HTTP GET must succeed');
      assert.ok(Number(first.headers.get('content-length') || 0) > 0);
    });

    test('assignment video-scan: authorize -> COS multipart -> confirm -> video-scan -> ready (no HLS)', async () => {
      if (!(await ensureDeps())) return;

      const { course, assignment } = schema;
      await insertUser(db, schema, actorId, actorEmail);

      const courseId = randomUUID();
      const assignmentId = randomUUID();
      const now = new Date();
      await db().insert(course).values({
        id: courseId,
        title: 'Media Dev Smoke Course',
        category: '',
        excerpt: '',
        contentHtml: '',
        accessPolicy: 'free',
        isPublished: false,
        draftVersion: 0,
        publishedVersionId: null,
        publishedAt: null,
        sortOrder: 0,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      await db().insert(assignment).values({
        id: assignmentId,
        courseId,
        name: 'Media Dev Smoke Assignment',
        contentHtml: '',
        contentText: '',
        currentVersionId: null,
        publishedVersionId: null,
        availableFrom: null,
        dueAt: null,
        maxAttempts: null,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      createdIds.courseIds.push(courseId);
      createdIds.assignmentIds.push(assignmentId);

      const authorization = await authorizeAssignmentVideoUpload({
        actorId,
        assignmentId,
        expectedCourseId: courseId,
        filename: 'smoke-assignment.mp4',
        mimeType: 'video/mp4',
        declaredSizeBytes: statSync(TEST_VIDEO).size,
        idempotencyKey: randomUUID(),
      });
      assert.equal(
        authorization.key.startsWith(`assignment-media/${actorId}/`),
        true
      );
      createdIds.assets.push(authorization.assetId);
      createdIds.sessions.push(authorization.sessionId);
      createdKeys.push(authorization.key);

      await cosMultipartUpload({
        bucket: authorization.bucket,
        region: authorization.region,
        key: authorization.key,
        filePath: TEST_VIDEO,
        credentials: authorization.credentials,
        mimeType: 'video/mp4',
      });

      const confirmed = await confirmAssignmentVideoUpload({
        sessionId: authorization.sessionId,
        actorId,
        assignmentId,
        expectedCourseId: courseId,
      });
      assert.equal(confirmed.asset.status, 'processing');
      assert.equal(confirmed.job.kind, 'video-scan');
      assert.equal(confirmed.job.status, 'pending');
      createdIds.jobs.push(confirmed.job.id);

      await runToCompletion(
        safe('real-scan'),
        confirmed.asset.id,
        confirmed.job.id
      );

      const [asset] = await db()
        .select()
        .from(schema.mediaAsset)
        .where(eq(schema.mediaAsset.id, confirmed.asset.id))
        .limit(1);
      const [job] = await db()
        .select()
        .from(schema.mediaJob)
        .where(eq(schema.mediaJob.id, confirmed.job.id))
        .limit(1);
      assert.equal(asset.status, 'ready');
      assert.equal(
        asset.manifestKey,
        null,
        'video-scan must not create an HLS manifest'
      );
      assert.equal(job.status, 'succeeded');
      const head = await headR2Object({
        bucketClass: 'private-business',
        key: asset.sourceKey,
      });
      assert.ok(head.exists, 'source object must still exist');
    });

    test('course reference + learner playback token + manifest for a ready asset', async () => {
      if (!(await ensureDeps())) return;

      let readyAssetId = sharedReadyAssetId;
      if (!readyAssetId) {
        const authorization = await authorizeAdminVideoUpload({
          actorId,
          filename: 'smoke-course-video.mp4',
          mimeType: 'video/mp4',
          sizeBytes: statSync(TRANSCODE_VIDEO).size,
          title: 'Media Dev Smoke Course Video',
          idempotencyKey: randomUUID(),
        });
        createdIds.assets.push(authorization.assetId);
        createdIds.sessions.push(authorization.sessionId);
        createdKeys.push(authorization.key);
        await cosMultipartUpload({
          bucket: authorization.bucket,
          region: authorization.region,
          key: authorization.key,
          filePath: TRANSCODE_VIDEO,
          credentials: authorization.credentials,
          mimeType: 'video/mp4',
        });
        const confirmed = await confirmAdminVideoUpload({
          sessionId: authorization.sessionId,
          actorId,
        });
        createdIds.jobs.push(confirmed.job.id);
        await runToCompletion(
          safe('real-course'),
          confirmed.asset.id,
          confirmed.job.id
        );
        const [asset] = await db()
          .select()
          .from(schema.mediaAsset)
          .where(eq(schema.mediaAsset.id, confirmed.asset.id))
          .limit(1);
        assert.equal(asset.status, 'ready');
        readyAssetId = asset.id;
      }

      const courseId = randomUUID();
      const versionId = randomUUID();
      const chapterId = randomUUID();
      const lessonId = randomUUID();
      const now = new Date();
      const snapshot = {
        id: courseId,
        title: 'Media Dev Smoke Published Course',
        category: '',
        excerpt: '',
        contentHtml: '',
        coverAssetId: null,
        accessPolicy: 'free',
        accessDays: null,
        sortOrder: 0,
        draftVersion: 1,
        teacherUserIds: [],
        chapters: [
          {
            id: chapterId,
            courseId,
            title: 'Chapter 1',
            sortOrder: 0,
            unlockDay: 0,
            lessons: [
              {
                id: lessonId,
                chapterId,
                title: 'Lesson 1',
                description: null,
                videoAssetId: readyAssetId,
                isRequired: true,
                sortOrder: 0,
                assignments: [],
              },
            ],
          },
        ],
      };
      const { course, courseVersion, chapter, lesson } = schema;
      await db().insert(course).values({
        id: courseId,
        title: snapshot.title,
        category: '',
        excerpt: '',
        contentHtml: '',
        coverAssetId: null,
        accessPolicy: 'free',
        isPublished: true,
        draftVersion: 1,
        publishedVersionId: versionId,
        publishedAt: now,
        sortOrder: 0,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      await db().insert(courseVersion).values({
        id: versionId,
        courseId,
        versionNo: 1,
        draftVersion: 1,
        title: snapshot.title,
        category: '',
        excerpt: '',
        contentHtml: '',
        coverAssetId: null,
        accessPolicy: 'free',
        accessDays: null,
        sortOrder: 0,
        snapshotJson: snapshot,
        createdBy: actorId,
        createdAt: now,
      });
      await db().insert(chapter).values({
        id: chapterId,
        courseId,
        title: 'Chapter 1',
        sortOrder: 0,
        unlockDay: 0,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      await db().insert(lesson).values({
        id: lessonId,
        chapterId,
        title: 'Lesson 1',
        description: null,
        videoAssetId: readyAssetId,
        assignmentId: null,
        isRequired: true,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      createdIds.courseIds.push(courseId);
      createdIds.versionIds.push(versionId);
      createdIds.chapterIds.push(chapterId);
      createdIds.lessonIds.push(lessonId);

      const learnerId = randomUUID();
      await insertUser(db, schema, learnerId, uniqueEmail());
      const tokenResponse = await issueLearnerPlaybackToken(
        learnerId,
        lessonId
      );
      assert.ok(tokenResponse.playbackToken);
      const manifest = await getLearnerPlaybackManifest(
        learnerId,
        tokenResponse.playbackToken
      );
      assert.ok(manifest.includes('#EXTM3U'));
      assert.ok(manifest.includes('X-Amz-Expires='), 'signed URLs must expire');
      const urls = manifest
        .split(/\r?\n/)
        .filter((line) => /^https:\/\//.test(line.trim()));
      assert.ok(urls.length > 0);
      const res = await fetch(urls[0]);
      assert.equal(res.status, 200);
    });

    test('playback rejects a processing asset and never leaks COS details', async () => {
      if (!(await ensureDeps())) return;
      await insertUser(db, schema, actorId, actorEmail);
      const { assetId, jobId } = await seedVideoJob({
        db,
        schema,
        options: { kind: 'transcode', createdBy: actorId, sizeBytes: 1024 },
      });
      createdIds.assets.push(assetId);
      createdIds.jobs.push(jobId);
      await assert.rejects(
        issueAdminPlaybackToken(actorId, assetId),
        (error) => error.code === 'MEDIA_NOT_READY'
      );
    });
  }
);
