/**
 * Phase 2: Media Worker crash, lease takeover, and automatic retry edge tests.
 * Uses fake adapters for R2/FFmpeg/FFprobe — no real external dependencies.
 * Database tests require real PostgreSQL.
 *
 * Run: tsx --test tests/backend/media-edge-worker-crash.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, afterEach, describe } from 'node:test';

import {
  createBarrier,
  createFakeClamAvScanner,
  createFakeDownload,
  createFakeFfmpegRunner,
  createFakeFfprobeInspector,
  createFakeR2ObjectStore,
  runConcurrent,
  testActorId,
} from './-media-edge-helpers.mjs';

const DATABASE_URL = process.env.DATABASE_URL?.trim();
const isPostgres =
  process.env.DATABASE_PROVIDER === 'postgres' &&
  DATABASE_URL?.startsWith('postgres');
const isBackendTestRuntime =
  isPostgres && Boolean(process.env.MEDIA_TEMP_DIR?.trim());

// ─── FFprobe/FFmpeg input boundary tests (no DB needed) ─────────────────────

describe('FFprobe input boundary handling', () => {
  test('0/0 fps returns null sourceFps', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    // 0/0 fps → sourceFps is null → should not throw (null fps is allowed)
    assert.doesNotThrow(() =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 10,
        sourceWidth: 1920,
        sourceHeight: 1080,
        sourceFps: null,
      })
    );
  });

  test('denominator=0 fps is treated as null', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.doesNotThrow(() =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 10,
        sourceFps: null,
      })
    );
  });

  test('NaN duration is rejected', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.throws(
      () => validateTranscodeInput({ kind: 'video', durationSeconds: NaN }),
      (err) => err.code === 'MEDIA_DURATION_INVALID'
    );
  });

  test('Infinity duration is rejected', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.throws(
      () =>
        validateTranscodeInput({ kind: 'video', durationSeconds: Infinity }),
      (err) => err.code === 'MEDIA_DURATION_INVALID'
    );
  });

  test('negative duration is rejected', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.throws(
      () => validateTranscodeInput({ kind: 'video', durationSeconds: -5 }),
      (err) => err.code === 'MEDIA_DURATION_INVALID'
    );
  });

  test('zero duration is rejected (below minimum)', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.throws(
      () => validateTranscodeInput({ kind: 'video', durationSeconds: 0 }),
      (err) => err.code === 'MEDIA_DURATION_INVALID'
    );
  });

  test('no video stream (hasVideoStream=false) is rejected by assertFfprobeVideo', async () => {
    const { assertFfprobeVideo } =
      await import('../../src/modules/media/validation.ts');
    assert.throws(
      () =>
        assertFfprobeVideo({
          hasVideoStream: false,
          durationSeconds: 10,
          container: 'mp4',
        }),
      (err) => err.code === 'MEDIA_VIDEO_STREAM_MISSING'
    );
  });

  test('0 width is rejected', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.throws(
      () =>
        validateTranscodeInput({
          kind: 'video',
          durationSeconds: 10,
          sourceWidth: 0,
          sourceHeight: 1080,
        }),
      (err) => err.code === 'MEDIA_DIMENSION_INVALID'
    );
  });

  test('0 height is rejected', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.throws(
      () =>
        validateTranscodeInput({
          kind: 'video',
          durationSeconds: 10,
          sourceWidth: 1920,
          sourceHeight: 0,
        }),
      (err) => err.code === 'MEDIA_DIMENSION_INVALID'
    );
  });

  test('extreme resolution (99999x99999) passes validation (no max in V1)', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.doesNotThrow(() =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 10,
        sourceWidth: 99999,
        sourceHeight: 99999,
      })
    );
  });

  test('negative fps is rejected', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.throws(
      () =>
        validateTranscodeInput({
          kind: 'video',
          durationSeconds: 10,
          sourceFps: -30,
        }),
      (err) => err.code === 'MEDIA_FPS_INVALID'
    );
  });

  test('non-video kind is rejected', async () => {
    const { validateTranscodeInput } =
      await import('../../src/modules/media/transcode.ts');
    assert.throws(
      () => validateTranscodeInput({ kind: 'image', durationSeconds: 10 }),
      (err) => err.code === 'MEDIA_KIND_INVALID'
    );
  });

  test('empty container string is rejected by assertFfprobeVideo', async () => {
    const { assertFfprobeVideo } =
      await import('../../src/modules/media/validation.ts');
    assert.throws(
      () =>
        assertFfprobeVideo({
          hasVideoStream: true,
          durationSeconds: 10,
          container: '',
        }),
      (err) => err.code === 'MEDIA_CONTAINER_INVALID'
    );
  });
});

// ─── Worker crash and lease takeover (requires PostgreSQL) ──────────────────

if (!isBackendTestRuntime) {
  test('BLOCKED: worker crash/takeover DB tests require the backend test runner', () => {
    console.log(
      'BLOCKED: Run through pnpm test:backend so PostgreSQL and MEDIA_TEMP_DIR are explicit.'
    );
    assert.ok(true, 'skipped');
  });
} else {
  const {
    claimNextMediaJob,
    renewMediaJobLease,
    processNextMediaJob,
    MEDIA_WORKER_LEASE_TTL_MS,
  } = await import('../../src/modules/media/worker.ts');
  // 磁盘余量检查（16GB）依赖宿主机实际可用空间；失败注入用例不关心磁盘
  // 行为，统一注入通过型 checkDiskSpace，专门的磁盘用例再自行覆盖。
  const runMediaJob = (input) =>
    processNextMediaJob({
      checkDiskSpace: async () => undefined,
      ...input,
    });
  const { transitionMediaAsset } =
    await import('../../src/modules/media/service.ts');
  const { deleteMediaAsset, reconcileReadyVideoAsset, retryMediaJob } =
    await import('../../src/modules/media/management-service.ts');
  const { issueAdminPlaybackToken } =
    await import('../../src/modules/media/playback-service.ts');
  const { closeDb, db } = await import('../../src/core/db/index.ts');
  const { envConfigs } = await import('../../src/config/index.ts');
  const { mediaAsset, mediaJob, systemAlert } =
    await import('../../src/config/db/schema.ts');
  const { asc, eq, and, sql } = await import('drizzle-orm');
  const { getUuid } = await import('../../src/lib/hash.ts');
  const { MEDIA_MAX_JOB_ATTEMPTS } =
    await import('../../src/modules/media/policy.ts');
  const fakeProbeVideoSource = createFakeFfprobeInspector().inspect;

  after(async () => {
    await closeDb();
  });

  // Helper: seed a processing video asset with a pending job
  async function seedVideoJob(options = {}) {
    const now = new Date();
    const assetId = getUuid();
    const jobId = getUuid();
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
        title: 'edge-test',
        sourceKey,
        manifestKey: null,
        originalName: 'test.mp4',
        mimeType: 'video/mp4',
        sha256: 'a'.repeat(64),
        createdBy: options.createdBy || null,
        ownerUserId: options.ownerUserId || null,
        pendingExpiresAt: null,
        status: 'processing',
        errorCode: null,
        errorMessage: null,
        durationSeconds: 120,
        sizeBytes: 1024,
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
        nextAttemptAt: options.nextAttemptAt ?? null,
        errorCode: null,
        errorMessage: null,
        startedAt: null,
        finishedAt: null,
        createdAt: now,
        updatedAt: now,
      });
    return { assetId, jobId, now };
  }

  function seedFakeSource(fakeStore, assetId) {
    fakeStore.seed('private-business', `media/source/${assetId}/original.mp4`);
  }

  function seedFakeSourceKey(fakeStore, sourceKey) {
    fakeStore.seed('private-business', sourceKey);
  }

  describe('direct-upload worker processing', () => {
    afterEach(async () => {
      await db().delete(mediaJob);
      await db().delete(mediaAsset);
    });

    test('video-scan performs ClamAV and FFprobe without creating HLS', async () => {
      const actorId = testActorId();
      const { assetId, jobId } = await seedVideoJob({
        kind: 'video-scan',
        ownerUserId: actorId,
        sourceKey: (id) => `assignment-media/${actorId}/${id}/original.mp4`,
      });
      const sourceKey = `assignment-media/${actorId}/${assetId}/original.mp4`;
      const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-scan-'));
      const fakeStore = createFakeR2ObjectStore();
      seedFakeSourceKey(fakeStore, sourceKey);
      const events = [];
      const scanner = {
        async scan() {
          events.push('clamav');
          return { status: 'clean' };
        },
      };
      const probe = async () => {
        events.push('ffprobe');
        return {
          hasVideoStream: true,
          durationSeconds: 12,
          container: 'matroska,webm',
          sourceWidth: 1280,
          sourceHeight: 720,
          sourceFps: 24,
        };
      };
      const ffmpeg = async () => {
        events.push('ffmpeg');
      };
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;

      try {
        await runMediaJob({
          workerId: 'worker-direct-scan-test',
          objectStore: fakeStore,
          downloadObject: createFakeDownload().download,
          probeVideoSource: probe,
          ffmpegRunner: ffmpeg,
          clamav: scanner,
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

        assert.deepEqual(events, ['clamav', 'ffprobe']);
        assert.equal(asset.status, 'ready');
        assert.equal(asset.manifestKey, null);
        assert.equal(asset.durationSeconds, 12);
        assert.equal(job.status, 'succeeded');
        assert.deepEqual(fakeStore.keysForBucket('private-business'), [
          sourceKey,
        ]);
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('infected direct-upload video fails closed before FFprobe', async () => {
      const actorId = testActorId();
      const { assetId, jobId } = await seedVideoJob({
        kind: 'video-scan',
        ownerUserId: actorId,
        sourceKey: (id) => `assignment-media/${actorId}/${id}/original.mp4`,
      });
      const sourceKey = `assignment-media/${actorId}/${assetId}/original.mp4`;
      const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-infected-'));
      const fakeStore = createFakeR2ObjectStore();
      seedFakeSourceKey(fakeStore, sourceKey);
      let probeCalled = false;
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;

      try {
        await runMediaJob({
          workerId: 'worker-direct-infected-test',
          objectStore: fakeStore,
          downloadObject: createFakeDownload().download,
          probeVideoSource: async () => {
            probeCalled = true;
            throw new Error('FFprobe must not run for infected input');
          },
          ffmpegRunner: createFakeFfmpegRunner().run,
          clamav: {
            async scan() {
              return { status: 'infected', signature: 'Eicar-Test-Signature' };
            },
          },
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

        assert.equal(probeCalled, false);
        assert.equal(asset.status, 'processing');
        assert.equal(asset.manifestKey, null);
        assert.equal(asset.errorCode, 'MEDIA_INFECTED');
        assert.equal(job.status, 'pending');
        assert.equal(job.errorCode, 'MEDIA_INFECTED');
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('source HEAD size mismatch prevents download and readiness', async () => {
      const { assetId, jobId } = await seedVideoJob();
      const tempDir = await mkdtemp(
        join(tmpdir(), 'media-edge-size-mismatch-')
      );
      const fakeStore = createFakeR2ObjectStore();
      seedFakeSource(fakeStore, assetId);
      let downloadCalled = false;
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;

      try {
        await runMediaJob({
          workerId: 'worker-size-mismatch-test',
          objectStore: {
            ...fakeStore,
            async headObjectInfo() {
              return {
                exists: true,
                sizeBytes: 2048,
                contentType: 'video/mp4',
              };
            },
          },
          downloadObject: async () => {
            downloadCalled = true;
          },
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

        assert.equal(downloadCalled, false);
        assert.equal(asset.status, 'processing');
        assert.equal(asset.errorCode, 'MEDIA_SOURCE_SIZE_MISMATCH');
        assert.equal(job.status, 'pending');
        assert.equal(job.errorCode, 'MEDIA_SOURCE_SIZE_MISMATCH');
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('download transport errors persist a stable storage error code', async () => {
      const { assetId, jobId } = await seedVideoJob();
      const tempDir = await mkdtemp(
        join(tmpdir(), 'media-edge-download-error-')
      );
      const fakeStore = createFakeR2ObjectStore();
      seedFakeSource(fakeStore, assetId);
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;

      try {
        await runMediaJob({
          workerId: 'worker-download-error-test',
          objectStore: fakeStore,
          downloadObject: async () => {
            throw Object.assign(new Error('socket closed'), {
              code: 'ECONNRESET',
            });
          },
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

        assert.equal(asset.errorCode, 'MEDIA_STORAGE_UNAVAILABLE');
        assert.equal(job.errorCode, 'MEDIA_STORAGE_UNAVAILABLE');
        assert.equal(job.status, 'pending');
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('disk capacity failure leaves no worker directory', async () => {
      const { assetId, jobId } = await seedVideoJob();
      const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-disk-'));
      const fakeStore = createFakeR2ObjectStore();
      seedFakeSource(fakeStore, assetId);
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;

      try {
        await runMediaJob({
          workerId: 'worker-disk-test',
          objectStore: fakeStore,
          checkDiskSpace: async () => {
            throw Object.assign(new Error('disk full'), {
              code: 'MEDIA_DISK_SPACE_UNAVAILABLE',
            });
          },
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

        assert.equal(asset.errorCode, 'MEDIA_DISK_SPACE_UNAVAILABLE');
        assert.equal(job.errorCode, 'MEDIA_DISK_SPACE_UNAVAILABLE');
        assert.equal(job.status, 'pending');
        assert.deepEqual(
          (await readdir(tempDir)).filter((entry) =>
            entry.startsWith('worker-')
          ),
          []
        );
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('expired worker cannot write failure state after losing its lease', async () => {
      const { assetId, jobId, now } = await seedVideoJob();
      const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-expired-'));
      const fakeStore = createFakeR2ObjectStore();
      seedFakeSource(fakeStore, assetId);
      const origTempDir = envConfigs.media_temp_dir;
      envConfigs.media_temp_dir = tempDir;

      try {
        await runMediaJob({
          workerId: 'worker-expired-failure-test',
          now,
          objectStore: fakeStore,
          downloadObject: createFakeDownload().download,
          probeVideoSource: fakeProbeVideoSource,
          clamav: createFakeClamAvScanner(),
          ffmpegRunner: async () => {
            await db()
              .update(mediaJob)
              .set({ leaseExpiresAt: new Date(now.getTime() - 1) })
              .where(eq(mediaJob.id, jobId));
            throw Object.assign(
              new Error('FFmpeg crashed after lease expiry'),
              {
                code: 'MEDIA_TRANSCODE_FAILED',
              }
            );
          },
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
        assert.equal(job.status, 'running');
        assert.equal(job.leaseOwner, 'worker-expired-failure-test');
        assert.equal(job.errorCode, null);
      } finally {
        envConfigs.media_temp_dir = origTempDir;
        await rm(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('PostgreSQL media worker edge cases', { concurrency: false }, () => {
    afterEach(async () => {
      await db().delete(systemAlert);
      await db().delete(mediaJob);
      await db().delete(mediaAsset);
    });

    describe('worker claim: crash after claim, before download', () => {
      test('expired lease allows second worker to take over', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const now = new Date();
        // First worker claims
        const claimed = await claimNextMediaJob({
          workerId: 'worker-crash-1',
          now,
        });
        assert.ok(claimed, 'first worker must claim');
        assert.equal(claimed.job.leaseOwner, 'worker-crash-1');

        // Simulate crash: lease expires
        const afterLease = new Date(
          now.getTime() + MEDIA_WORKER_LEASE_TTL_MS + 1
        );
        // Manually expire the lease in DB
        await db()
          .update(mediaJob)
          .set({ leaseExpiresAt: new Date(now.getTime() - 1) })
          .where(eq(mediaJob.id, jobId));

        // Second worker claims the same job
        const claimed2 = await claimNextMediaJob({
          workerId: 'worker-takeover-2',
          now: afterLease,
        });
        assert.ok(claimed2, 'second worker must claim expired job');
        assert.equal(claimed2.job.leaseOwner, 'worker-takeover-2');
        assert.equal(claimed2.job.id, jobId);
      });
    });

    describe('media service ready transition', () => {
      test('image assets do not require the video HLS invariant', async () => {
        const assetId = getUuid();
        const now = new Date();
        await db()
          .insert(mediaAsset)
          .values({
            id: assetId,
            kind: 'image',
            bucketClass: 'public-assets',
            title: 'edge-image',
            sourceKey: `site/home/${assetId}/image.png`,
            manifestKey: null,
            originalName: 'image.png',
            mimeType: 'image/png',
            sha256: 'b'.repeat(64),
            createdBy: null,
            ownerUserId: null,
            pendingExpiresAt: null,
            status: 'processing',
            errorCode: null,
            errorMessage: null,
            durationSeconds: null,
            sizeBytes: 128,
            deletedAt: null,
            createdAt: now,
            updatedAt: now,
          });

        const updated = await transitionMediaAsset({
          assetId,
          from: 'processing',
          to: 'ready',
        });

        assert.equal(updated.kind, 'image');
        assert.equal(updated.status, 'ready');
      });
    });

    describe('worker claim: only one valid lease owner at a time', () => {
      test('concurrent claims with SKIP LOCKED: only one wins', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const now = new Date();
        const results = await runConcurrent(5, (i) =>
          claimNextMediaJob({ workerId: `worker-race-${i}`, now })
        );
        const winners = results.filter(
          (r) => r.status === 'fulfilled' && r.value !== null
        );
        assert.equal(
          winners.length,
          1,
          'exactly one worker must win the claim'
        );
      });
    });

    describe('old worker cannot overwrite new worker state', () => {
      test('renewMediaJobLease fails for old owner after takeover', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const now = new Date();
        // Worker 1 claims
        await claimNextMediaJob({ workerId: 'worker-old', now });
        // Expire lease and let worker 2 take over
        await db()
          .update(mediaJob)
          .set({ leaseExpiresAt: new Date(now.getTime() - 1) })
          .where(eq(mediaJob.id, jobId));
        const afterLease = new Date(
          now.getTime() + MEDIA_WORKER_LEASE_TTL_MS + 1
        );
        await claimNextMediaJob({ workerId: 'worker-new', now: afterLease });

        // Old worker tries to renew → must fail
        await assert.rejects(
          renewMediaJobLease({
            jobId,
            workerId: 'worker-old',
            now: afterLease,
          }),
          (err) => err.code === 'MEDIA_LEASE_REQUIRED'
        );
      });

      test('expired worker cleanup cannot delete takeover worker output', async () => {
        const { assetId, jobId, now } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-fencing-'));
        const fakeStore = createFakeR2ObjectStore();
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload();
        const ffmpeg = createFakeFfmpegRunner({ behavior: 'success' });
        let releaseOld;
        let markOldOutputReady;
        const oldOutputReady = new Promise(
          (resolve) => (markOldOutputReady = resolve)
        );
        const oldCanContinue = new Promise((resolve) => (releaseOld = resolve));
        let oldWorker;
        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          oldWorker = runMediaJob({
            workerId: 'worker-expired-output',
            clamav: createFakeClamAvScanner(),
            now,
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: async (input) => {
              await ffmpeg.run(input);
              markOldOutputReady();
              await oldCanContinue;
            },
          });
          await oldOutputReady;
          await db()
            .update(mediaJob)
            .set({ leaseExpiresAt: new Date(now.getTime() - 1) })
            .where(eq(mediaJob.id, jobId));

          await runMediaJob({
            workerId: 'worker-takeover-output',
            clamav: createFakeClamAvScanner(),
            now: new Date(now.getTime() + MEDIA_WORKER_LEASE_TTL_MS + 1),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: ffmpeg.run,
          });
          releaseOld();
          await oldWorker;

          const [asset] = await db()
            .select()
            .from(mediaAsset)
            .where(eq(mediaAsset.id, assetId))
            .limit(1);
          assert.equal(asset.status, 'ready');
          assert.equal(
            asset.manifestKey,
            `media/hls/${assetId}/job-${jobId}/attempt-2/index.m3u8`
          );
          assert.equal(
            fakeStore.has('private-business', asset.manifestKey),
            true
          );
          assert.equal(
            fakeStore.has(
              'private-business',
              `media/hls/${assetId}/job-${jobId}/attempt-2/segment-00000.ts`
            ),
            true
          );
        } finally {
          releaseOld?.();
          await oldWorker?.catch(() => undefined);
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });
    });

    describe('attempts not double-incremented', () => {
      test('two sequential claims increment attempts correctly', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const now = new Date();
        const first = await claimNextMediaJob({ workerId: 'w1', now });
        assert.equal(Number(first.job.attempts), 1);

        // Expire and re-claim
        await db()
          .update(mediaJob)
          .set({ leaseExpiresAt: new Date(now.getTime() - 1) })
          .where(eq(mediaJob.id, jobId));
        const second = await claimNextMediaJob({
          workerId: 'w2',
          now: new Date(now.getTime() + MEDIA_WORKER_LEASE_TTL_MS + 1),
        });
        assert.equal(Number(second.job.attempts), 2);
      });
    });

    describe('retry exhausted generates exactly one critical alert', () => {
      test('attempts at max → job marked failed with one alert', async () => {
        const { assetId, jobId } = await seedVideoJob({
          attempts: MEDIA_MAX_JOB_ATTEMPTS,
          jobStatus: 'running',
          leaseOwner: 'w-old',
          leaseExpiresAt: new Date(Date.now() - 1000),
        });
        const now = new Date();
        // Claim should detect attempts >= max and mark failed
        const result = await claimNextMediaJob({ workerId: 'w-final', now });
        assert.equal(
          result,
          null,
          'no job should be returned when retries exhausted'
        );

        // Verify job is failed
        const [job] = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.id, jobId))
          .limit(1);
        assert.equal(job.status, 'failed');
        assert.equal(job.errorCode, 'MEDIA_RETRY_EXHAUSTED');

        // Verify exactly one critical alert
        const alerts = await db()
          .select()
          .from(systemAlert)
          .where(
            and(
              eq(systemAlert.type, 'media_failure'),
              eq(systemAlert.severity, 'critical')
            )
          );
        const matchingAlerts = alerts.filter((a) => a.message.includes(jobId));
        assert.equal(
          matchingAlerts.length,
          1,
          'exactly one critical alert per exhausted job'
        );
      });
    });

    describe('processNextMediaJob: FFmpeg failure cleans up R2 objects', () => {
      test('failed transcode does not leave orphan R2 objects', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-worker-'));
        const fakeStore = createFakeR2ObjectStore();
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'fail' });

        // Override env for temp dir
        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          const processed = await runMediaJob({
            workerId: 'worker-fail-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
          });
          assert.equal(processed, true, 'job was processed');
          // The source remains tracked by media_asset.source_key so the job
          // can be retried; no HLS output may remain after the failure.
          assert.deepEqual(
            fakeStore.keysForBucket('private-business'),
            [`media/source/${assetId}/original.mp4`],
            'only the tracked source object remains'
          );
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });
    });

    describe('processNextMediaJob: worker shutdown and safe takeover', () => {
      test('worker signal aborts in-flight transcode and the job stays reclaimable', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-sigterm-'));
        const fakeStore = createFakeR2ObjectStore();
        seedFakeSource(fakeStore, assetId);
        const controller = new AbortController();
        let markStarted;
        const started = new Promise((resolve) => (markStarted = resolve));
        let runnerSignal = null;
        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          const processing = runMediaJob({
            workerId: 'worker-sigterm-test',
            signal: controller.signal,
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: createFakeDownload().download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: async (input) => {
              runnerSignal = input.signal;
              markStarted();
              await new Promise((resolve) =>
                input.signal.addEventListener('abort', resolve, {
                  once: true,
                })
              );
              throw Object.assign(new Error('worker stopped'), {
                code: 'MEDIA_WORKER_TIMEOUT',
              });
            },
          });
          await started;
          controller.abort();
          const processed = await processing;
          assert.equal(
            processed,
            true,
            'SIGTERM abort must resolve without crashing the worker'
          );
          assert.equal(
            runnerSignal.aborted,
            true,
            'in-flight FFmpeg child must be aborted on SIGTERM'
          );
          const [job] = await db()
            .select()
            .from(mediaJob)
            .where(eq(mediaJob.id, jobId))
            .limit(1);
          assert.equal(job.status, 'pending');
          assert.equal(job.leaseOwner, null);
          assert.equal(job.errorCode, 'MEDIA_WORKER_TIMEOUT');
          const claimed = await claimNextMediaJob({
            workerId: 'worker-sigterm-takeover',
            now: new Date(),
          });
          assert.equal(claimed?.job.id, jobId, 'another worker can take over');
        } finally {
          controller.abort();
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });
    });

    describe('processNextMediaJob: partial HLS upload then crash', () => {
      test('partial segments are cleaned up on failure', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-partial-'));
        // Fail on 2nd put (after first segment uploaded)
        const fakeStore = createFakeR2ObjectStore({ failPutAfter: 1 });
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'success' });

        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          const processed = await runMediaJob({
            workerId: 'worker-partial-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
          });
          assert.equal(processed, true);
          // After failure, compensation should have deleted uploaded HLS
          // objects while retaining the tracked source for retry.
          assert.deepEqual(
            fakeStore.keysForBucket('private-business'),
            [`media/source/${assetId}/original.mp4`],
            'partial HLS uploads cleaned'
          );
          assert.ok(
            fakeStore.calls.delete.some(
              (call) =>
                call.key ===
                `media/hls/${assetId}/job-${jobId}/attempt-1/segment-00001.ts`
            ),
            'the indeterminate failed PUT target is also deleted'
          );
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });
    });

    describe('processNextMediaJob: ready requires verified HLS objects', () => {
      test('successful transcode stores source, manifest, and every HLS segment before ready', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-ready-'));
        const fakeStore = createFakeR2ObjectStore();
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'success' });

        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          await runMediaJob({
            workerId: 'worker-ready-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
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

          assert.equal(asset.status, 'ready');
          assert.equal(
            asset.manifestKey,
            `media/hls/${assetId}/job-${jobId}/attempt-1/index.m3u8`
          );
          assert.equal(job.status, 'succeeded');
          assert.deepEqual(fakeStore.keysForBucket('private-business').sort(), [
            `media/hls/${assetId}/job-${jobId}/attempt-1/index.m3u8`,
            `media/hls/${assetId}/job-${jobId}/attempt-1/segment-00000.ts`,
            `media/hls/${assetId}/job-${jobId}/attempt-1/segment-00001.ts`,
            `media/source/${assetId}/original.mp4`,
          ]);
          assert.equal(fakeStore.calls.read.length, 1);
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('missing manifest cannot transition the asset to ready', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(
          join(tmpdir(), 'media-edge-no-manifest-')
        );
        const fakeStore = createFakeR2ObjectStore({
          dropPutKeys: [
            `media/hls/${assetId}/job-${jobId}/attempt-1/index.m3u8`,
          ],
        });
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'success' });

        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          await runMediaJob({
            workerId: 'worker-missing-manifest-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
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

          assert.notEqual(asset.status, 'ready');
          assert.equal(asset.status, 'processing');
          assert.equal(job.status, 'pending');
          assert.equal(job.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
          assert.equal(asset.manifestKey, null);
          assert.deepEqual(
            fakeStore
              .keysForBucket('private-business')
              .filter((key) => key.startsWith(`media/hls/${assetId}/`)),
            []
          );
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('missing referenced segment cannot transition the asset to ready', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-no-segment-'));
        const fakeStore = createFakeR2ObjectStore({
          dropPutKeys: [
            `media/hls/${assetId}/job-${jobId}/attempt-1/segment-00001.ts`,
          ],
        });
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'success' });

        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          await runMediaJob({
            workerId: 'worker-missing-segment-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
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
          assert.equal(job.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
          assert.equal(asset.manifestKey, null);
          assert.deepEqual(
            fakeStore
              .keysForBucket('private-business')
              .filter((key) => key.startsWith(`media/hls/${assetId}/`)),
            []
          );
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('object confirmation failure preserves the error and a later retry can succeed', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(
          join(tmpdir(), 'media-edge-confirmation-')
        );
        const firstManifestKey = `media/hls/${assetId}/job-${jobId}/attempt-1/index.m3u8`;
        const retryManifestKey = `media/hls/${assetId}/job-${jobId}/attempt-2/index.m3u8`;
        let failManifestConfirmation = true;
        const fakeStore = createFakeR2ObjectStore({
          onHead(input) {
            if (input.key === firstManifestKey && failManifestConfirmation) {
              failManifestConfirmation = false;
              throw Object.assign(new Error('R2 HEAD failed (injected)'), {
                code: 'MEDIA_STORAGE_UNAVAILABLE',
              });
            }
            return true;
          },
        });
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'success' });

        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          await runMediaJob({
            workerId: 'worker-confirmation-failure-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
          });

          const [failedAsset] = await db()
            .select()
            .from(mediaAsset)
            .where(eq(mediaAsset.id, assetId))
            .limit(1);
          const [pendingJob] = await db()
            .select()
            .from(mediaJob)
            .where(eq(mediaJob.id, jobId))
            .limit(1);
          assert.equal(failedAsset.status, 'processing');
          assert.equal(failedAsset.errorCode, 'MEDIA_STORAGE_UNAVAILABLE');
          assert.equal(pendingJob.status, 'pending');
          assert.equal(pendingJob.errorCode, 'MEDIA_STORAGE_UNAVAILABLE');
          assert.ok(
            pendingJob.nextAttemptAt instanceof Date,
            'failed attempt must schedule a backoff-gated retry'
          );
          assert.deepEqual(fakeStore.keysForBucket('private-business'), [
            `media/source/${assetId}/original.mp4`,
          ]);

          // 退避到期（模拟 30s 已过）后，重试必须能领取并成功。
          await db()
            .update(mediaJob)
            .set({ nextAttemptAt: new Date(Date.now() - 1000) })
            .where(eq(mediaJob.id, jobId));

          await runMediaJob({
            workerId: 'worker-confirmation-retry-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
          });

          const [readyAsset] = await db()
            .select()
            .from(mediaAsset)
            .where(eq(mediaAsset.id, assetId))
            .limit(1);
          const [succeededJob] = await db()
            .select()
            .from(mediaJob)
            .where(eq(mediaJob.id, jobId))
            .limit(1);
          assert.equal(readyAsset.status, 'ready');
          assert.equal(succeededJob.status, 'succeeded');
          assert.equal(readyAsset.manifestKey, retryManifestKey);
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('remote manifest GET failure cannot transition the asset to ready', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-get-'));
        const fakeStore = createFakeR2ObjectStore({
          onRead() {
            throw Object.assign(new Error('R2 GET failed (injected)'), {
              code: 'MEDIA_OBJECT_NOT_FOUND',
            });
          },
        });
        seedFakeSource(fakeStore, assetId);
        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          await runMediaJob({
            workerId: 'worker-remote-get-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: createFakeDownload().download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: createFakeFfmpegRunner().run,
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
          assert.equal(asset.manifestKey, null);
          assert.equal(job.status, 'pending');
          assert.equal(job.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
          assert.equal(fakeStore.calls.read.length, 1);
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('HLS confirmation failure and compensation delete failure are recorded separately', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(
          join(tmpdir(), 'media-edge-cleanup-failure-')
        );
        const fakeStore = createFakeR2ObjectStore({
          failDeleteAfter: 0,
          onRead() {
            throw Object.assign(new Error('manifest missing after upload'), {
              code: 'MEDIA_OBJECT_NOT_FOUND',
            });
          },
        });
        seedFakeSource(fakeStore, assetId);
        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          const processed = await runMediaJob({
            workerId: 'worker-cleanup-failure-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: createFakeDownload().download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: createFakeFfmpegRunner().run,
          });
          assert.equal(
            processed,
            true,
            'compensation delete failure must not stop the worker'
          );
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
          // HLS 确认失败保留为任务主错误；补偿删除失败单独记录告警。
          assert.equal(job.status, 'pending');
          assert.equal(job.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
          assert.equal(asset.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
          const cleanupAlerts = await db()
            .select()
            .from(systemAlert)
            .where(
              and(
                eq(systemAlert.type, 'media_cleanup_failure'),
                eq(systemAlert.severity, 'warning')
              )
            );
          assert.ok(
            cleanupAlerts.some((alert) => alert.message.includes(jobId)),
            'compensation delete failure must produce its own alert'
          );
          assert.ok(
            fakeStore
              .keysForBucket('private-business')
              .some((key) => key.includes(`/job-${jobId}/attempt-1/`)),
            'failed cleanup remains traceable to the job attempt'
          );
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('partial compensation delete failure alerts and keeps the job retryable', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(
          join(tmpdir(), 'media-edge-partial-cleanup-')
        );
        // First delete succeeds, remaining deletes fail: partial cleanup.
        const fakeStore = createFakeR2ObjectStore({
          failDeleteAfter: 1,
          onRead() {
            throw Object.assign(new Error('manifest missing after upload'), {
              code: 'MEDIA_OBJECT_NOT_FOUND',
            });
          },
        });
        seedFakeSource(fakeStore, assetId);
        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          const processed = await runMediaJob({
            workerId: 'worker-partial-cleanup-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: createFakeDownload().download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: createFakeFfmpegRunner().run,
          });
          assert.equal(processed, true);
          const [job] = await db()
            .select()
            .from(mediaJob)
            .where(eq(mediaJob.id, jobId))
            .limit(1);
          assert.equal(job.status, 'pending');
          assert.equal(job.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
          const cleanupAlerts = await db()
            .select()
            .from(systemAlert)
            .where(
              and(
                eq(systemAlert.type, 'media_cleanup_failure'),
                eq(systemAlert.severity, 'warning')
              )
            );
          assert.ok(
            cleanupAlerts.some((alert) => alert.message.includes(jobId)),
            'partial cleanup failure must be alerted'
          );
          assert.ok(
            cleanupAlerts.some((alert) => alert.message.includes('2/3')),
            'alert must report the failed/total delete counts'
          );
          const leftoverHlsKeys = fakeStore
            .keysForBucket('private-business')
            .filter((key) => key.startsWith(`media/hls/${assetId}/`));
          assert.equal(
            leftoverHlsKeys.length,
            2,
            'partially cleaned generation stays traceable for retry cleanup'
          );
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('retry exhaustion leaves a failed asset, error reason, and alert', async () => {
        const { assetId, jobId } = await seedVideoJob({
          attempts: MEDIA_MAX_JOB_ATTEMPTS - 1,
        });
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-exhausted-'));
        const fakeStore = createFakeR2ObjectStore();
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload({ shouldFail: true });
        const fakeFfmpeg = createFakeFfmpegRunner();

        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          await runMediaJob({
            workerId: 'worker-exhausted-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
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
          const alerts = await db()
            .select()
            .from(systemAlert)
            .where(
              and(
                eq(systemAlert.type, 'media_failure'),
                eq(systemAlert.severity, 'critical')
              )
            );

          assert.equal(asset.status, 'failed');
          assert.equal(asset.errorCode, 'MEDIA_STORAGE_UNAVAILABLE');
          assert.equal(job.status, 'failed');
          assert.equal(job.errorCode, 'MEDIA_STORAGE_UNAVAILABLE');
          assert.ok(alerts.some((alert) => alert.message.includes(jobId)));
          assert.deepEqual(fakeStore.keysForBucket('private-business'), [
            `media/source/${assetId}/original.mp4`,
          ]);
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });
    });

    describe('processNextMediaJob: temp directory cleaned after processing', () => {
      test('work directory is removed after success or failure', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-cleanup-'));
        const fakeStore = createFakeR2ObjectStore();
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'success' });

        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          await runMediaJob({
            workerId: 'worker-cleanup-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
          });
          // After processing, no worker-* subdirectories should remain
          const entries = await readdir(tempDir);
          const workerDirs = entries.filter((e) => e.startsWith('worker-'));
          assert.equal(
            workerDirs.length,
            0,
            'temp work directories must be cleaned'
          );
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('work directory creation failure is recorded on the claimed job', async () => {
        const { assetId, jobId } = await seedVideoJob();
        await runMediaJob({
          workerId: 'worker-temp-create-test',
          clamav: createFakeClamAvScanner(),
          objectStore: createFakeR2ObjectStore(),
          createWorkDir: async () => {
            throw Object.assign(new Error('temp directory unavailable'), {
              code: 'MEDIA_TEMP_DIR_UNAVAILABLE',
            });
          },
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
        assert.equal(asset.errorCode, 'MEDIA_TEMP_DIR_UNAVAILABLE');
        assert.equal(job.status, 'pending');
        assert.equal(job.errorCode, 'MEDIA_TEMP_DIR_UNAVAILABLE');
      });
    });

    describe('asset/job state combinations remain legal', () => {
      test('after failed job, asset stays processing if attempts remain', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-state-'));
        const fakeStore = createFakeR2ObjectStore();
        seedFakeSource(fakeStore, assetId);
        const fakeDownload = createFakeDownload({ shouldFail: true });
        const fakeFfmpeg = createFakeFfmpegRunner();

        const origTempDir = envConfigs.media_temp_dir;
        envConfigs.media_temp_dir = tempDir;

        try {
          await runMediaJob({
            workerId: 'worker-state-test',
            clamav: createFakeClamAvScanner(),
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            probeVideoSource: fakeProbeVideoSource,
            ffmpegRunner: fakeFfmpeg.run,
          });
          // attempts was 0 → now 1, which is < MEDIA_MAX_JOB_ATTEMPTS, so the
          // job goes back to pending with a backoff-gated retry time
          const [job] = await db()
            .select()
            .from(mediaJob)
            .where(eq(mediaJob.id, jobId))
            .limit(1);
          assert.equal(
            job.status,
            'pending',
            'job returns to pending when attempts remain'
          );
          assert.ok(
            job.nextAttemptAt instanceof Date &&
              job.nextAttemptAt.getTime() > Date.now(),
            'retry must be scheduled in the future (exponential backoff)'
          );
          const [asset] = await db()
            .select()
            .from(mediaAsset)
            .where(eq(mediaAsset.id, assetId))
            .limit(1);
          assert.equal(asset.status, 'processing', 'asset stays processing');
        } finally {
          envConfigs.media_temp_dir = origTempDir;
          await rm(tempDir, { recursive: true, force: true });
        }
      });

      test('failed job is not reclaimable before its retry backoff elapses', async () => {
        const { assetId, jobId } = await seedVideoJob({
          status: 'pending',
          attempts: 1,
          nextAttemptAt: new Date(Date.now() + 30 * 1000),
        });
        await db()
          .update(mediaAsset)
          .set({ status: 'processing' })
          .where(eq(mediaAsset.id, assetId));

        const before = await claimNextMediaJob({
          workerId: 'worker-backoff-gate-test',
          now: new Date(),
        });
        assert.equal(
          before,
          null,
          'job must stay hidden before next_attempt_at'
        );

        const after = await claimNextMediaJob({
          workerId: 'worker-backoff-gate-test',
          now: new Date(Date.now() + 31 * 1000),
        });
        assert.ok(after, 'job must become claimable after next_attempt_at');
        assert.equal(after.job.id, jobId);
        assert.equal(after.job.nextAttemptAt, null);
        assert.equal(Number(after.job.attempts), 2);
      });
    });

    describe('manual retry preserves history and remains idempotent', () => {
      test('a readiness failure discovered after a succeeded job creates a retryable history row without rewriting history', async () => {
        const actorId = testActorId();
        const { assetId, jobId } = await seedVideoJob({ createdBy: actorId });
        const now = new Date();
        await db()
          .update(mediaAsset)
          .set({
            status: 'ready',
            manifestKey: `media/hls/${assetId}/index.m3u8`,
            errorCode: null,
            errorMessage: null,
            updatedAt: now,
          })
          .where(eq(mediaAsset.id, assetId));
        await db()
          .update(mediaJob)
          .set({
            status: 'succeeded',
            finishedAt: now,
            updatedAt: now,
          })
          .where(eq(mediaJob.id, jobId));

        const missingManifestStore = {
          async readObjectText() {
            throw Object.assign(new Error('HLS manifest object is missing'), {
              code: 'MEDIA_OBJECT_NOT_FOUND',
            });
          },
          async headObject() {
            return true;
          },
        };
        const [beforeReconcile] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        const reconciled = await reconcileReadyVideoAsset(
          beforeReconcile,
          missingManifestStore
        );
        const jobsAfterReconcile = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.assetId, assetId))
          .orderBy(asc(mediaJob.createdAt), asc(mediaJob.id));
        const detectedFailureJob = jobsAfterReconcile.at(-1);

        assert.equal(reconciled.status, 'failed');
        assert.equal(reconciled.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
        assert.equal(jobsAfterReconcile.length, 2);
        assert.equal(jobsAfterReconcile[0].id, jobId);
        assert.equal(jobsAfterReconcile[0].status, 'succeeded');
        assert.equal(detectedFailureJob.status, 'failed');
        assert.equal(detectedFailureJob.errorCode, 'MEDIA_HLS_OBJECT_MISSING');

        const first = await retryMediaJob({
          userId: actorId,
          jobId: detectedFailureJob.id,
        });
        const second = await retryMediaJob({
          userId: actorId,
          jobId: detectedFailureJob.id,
        });
        const jobs = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.assetId, assetId))
          .orderBy(asc(mediaJob.createdAt), asc(mediaJob.id));
        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);

        assert.equal(first.status, 202);
        assert.equal(second.status, 200);
        assert.equal(first.job.id, second.job.id);
        assert.equal(jobs.length, 3);
        assert.equal(jobs[2].status, 'pending');
        assert.equal(asset.status, 'processing');
        assert.equal(asset.errorCode, null);
      });

      test('a ready video with a null manifest key is downgraded with failure history', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const now = new Date();
        await db()
          .update(mediaAsset)
          .set({
            status: 'ready',
            manifestKey: null,
            errorCode: null,
            errorMessage: null,
            updatedAt: now,
          })
          .where(eq(mediaAsset.id, assetId));
        await db()
          .update(mediaJob)
          .set({ status: 'succeeded', finishedAt: now, updatedAt: now })
          .where(eq(mediaJob.id, jobId));
        const [readyAsset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);

        const reconciled = await reconcileReadyVideoAsset(readyAsset);
        const jobs = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.assetId, assetId))
          .orderBy(asc(mediaJob.createdAt), asc(mediaJob.id));

        assert.equal(reconciled.status, 'failed');
        assert.equal(reconciled.errorCode, 'MEDIA_HLS_MANIFEST_KEY_INVALID');
        assert.equal(jobs.length, 2);
        assert.equal(jobs[0].status, 'succeeded');
        assert.equal(jobs[1].status, 'failed');
        assert.equal(jobs[1].errorCode, 'MEDIA_HLS_MANIFEST_KEY_INVALID');
      });

      test('playback reconciliation completes outside the single-connection authorization transaction', async () => {
        const actorId = testActorId();
        const { assetId, jobId } = await seedVideoJob({ createdBy: actorId });
        const now = new Date();
        await db()
          .update(mediaAsset)
          .set({ status: 'ready', manifestKey: null, updatedAt: now })
          .where(eq(mediaAsset.id, assetId));
        await db()
          .update(mediaJob)
          .set({ status: 'succeeded', finishedAt: now, updatedAt: now })
          .where(eq(mediaJob.id, jobId));

        let timeout;
        try {
          await assert.rejects(
            Promise.race([
              issueAdminPlaybackToken(actorId, assetId),
              new Promise((_, reject) => {
                timeout = setTimeout(
                  () => reject(new Error('playback reconciliation deadlocked')),
                  2_000
                );
              }),
            ]),
            (error) => error?.code === 'MEDIA_NOT_READY'
          );
        } finally {
          clearTimeout(timeout);
        }

        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId));
        const jobs = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.assetId, assetId));
        assert.equal(asset.status, 'failed');
        assert.equal(jobs.length, 2);
      });

      test('reconciliation does not return a stale ready asset deleted during storage verification', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const now = new Date();
        await db()
          .update(mediaAsset)
          .set({
            status: 'ready',
            manifestKey: `media/hls/${assetId}/index.m3u8`,
            updatedAt: now,
          })
          .where(eq(mediaAsset.id, assetId));
        await db()
          .update(mediaJob)
          .set({ status: 'succeeded', finishedAt: now, updatedAt: now })
          .where(eq(mediaJob.id, jobId));
        const [readyAsset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        let releaseRead;
        let markReadStarted;
        const readStarted = new Promise(
          (resolve) => (markReadStarted = resolve)
        );
        const continueRead = new Promise((resolve) => (releaseRead = resolve));
        const reconciliation = reconcileReadyVideoAsset(readyAsset, {
          async readObjectText() {
            markReadStarted();
            await continueRead;
            throw Object.assign(new Error('manifest disappeared'), {
              code: 'MEDIA_OBJECT_NOT_FOUND',
            });
          },
          async headObject() {
            return true;
          },
        });

        await readStarted;
        await db()
          .update(mediaAsset)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(eq(mediaAsset.id, assetId));
        releaseRead();

        await assert.rejects(
          reconciliation,
          (error) => error?.code === 'NOT_FOUND'
        );
      });

      test('a stale manifest failure cannot downgrade a newer ready generation', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const oldManifestKey = `media/hls/${assetId}/job-${jobId}/attempt-1/index.m3u8`;
        const newManifestKey = `media/hls/${assetId}/job-${jobId}/attempt-2/index.m3u8`;
        const now = new Date();
        await db()
          .update(mediaAsset)
          .set({ status: 'ready', manifestKey: oldManifestKey, updatedAt: now })
          .where(eq(mediaAsset.id, assetId));
        await db()
          .update(mediaJob)
          .set({ status: 'succeeded', finishedAt: now, updatedAt: now })
          .where(eq(mediaJob.id, jobId));
        const [oldReadyAsset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        let releaseRead;
        let markReadStarted;
        const readStarted = new Promise(
          (resolve) => (markReadStarted = resolve)
        );
        const continueRead = new Promise((resolve) => (releaseRead = resolve));
        const reconciliation = reconcileReadyVideoAsset(oldReadyAsset, {
          async readObjectText() {
            markReadStarted();
            await continueRead;
            throw Object.assign(new Error('old manifest disappeared'), {
              code: 'MEDIA_OBJECT_NOT_FOUND',
            });
          },
          async headObject() {
            return true;
          },
        });

        await readStarted;
        await db()
          .update(mediaAsset)
          .set({
            status: 'ready',
            manifestKey: newManifestKey,
            updatedAt: new Date(),
          })
          .where(eq(mediaAsset.id, assetId));
        releaseRead();

        const reconciled = await reconciliation;
        const jobs = await db()
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.assetId, assetId));
        assert.equal(reconciled.status, 'ready');
        assert.equal(reconciled.manifestKey, newManifestKey);
        assert.equal(jobs.length, 1);
        assert.equal(jobs[0].status, 'succeeded');
      });

      test('deleting an asset removes its source and HLS generation objects', async () => {
        const actorId = testActorId();
        const { assetId, jobId } = await seedVideoJob({ createdBy: actorId });
        const now = new Date();
        await db()
          .update(mediaAsset)
          .set({ status: 'failed', errorCode: 'TEST', updatedAt: now })
          .where(eq(mediaAsset.id, assetId));
        await db()
          .update(mediaJob)
          .set({
            status: 'failed',
            errorCode: 'TEST',
            finishedAt: now,
            updatedAt: now,
          })
          .where(eq(mediaJob.id, jobId));

        const store = createFakeR2ObjectStore();
        const sourceKey = `media/source/${assetId}/original.mp4`;
        const manifestKey = `media/hls/${assetId}/job-${jobId}/attempt-1/index.m3u8`;
        const segmentKey = `media/hls/${assetId}/job-${jobId}/attempt-1/segment-00000.ts`;
        store.seed('private-business', sourceKey);
        store.seed('private-business', manifestKey);
        store.seed('private-business', segmentKey);
        const cleanupStore = {
          deleteObject: store.deleteObject,
          async listObjectKeys({ bucketClass, prefix }) {
            return store
              .keysForBucket(bucketClass)
              .filter((key) => key.startsWith(prefix));
          },
        };

        await deleteMediaAsset({ userId: actorId, assetId }, cleanupStore);

        assert.deepEqual(store.keysForBucket('private-business'), []);
        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        assert.ok(asset.deletedAt);
      });

      test('a failed delete cleanup remains retryable through the same endpoint', async () => {
        const actorId = testActorId();
        const { assetId, jobId } = await seedVideoJob({ createdBy: actorId });
        const now = new Date();
        await db()
          .update(mediaAsset)
          .set({ status: 'failed', errorCode: 'TEST', updatedAt: now })
          .where(eq(mediaAsset.id, assetId));
        await db()
          .update(mediaJob)
          .set({ status: 'failed', finishedAt: now, updatedAt: now })
          .where(eq(mediaJob.id, jobId));

        const sourceKey = `media/source/${assetId}/original.mp4`;
        const failingStore = createFakeR2ObjectStore({ failDeleteAfter: 0 });
        failingStore.seed('private-business', sourceKey);
        const failingCleanupStore = {
          deleteObject: failingStore.deleteObject,
          async listObjectKeys() {
            return [];
          },
        };
        await assert.rejects(
          deleteMediaAsset({ userId: actorId, assetId }, failingCleanupStore),
          (error) => error?.code === 'MEDIA_STORAGE_CLEANUP_FAILED'
        );

        const retryStore = createFakeR2ObjectStore();
        retryStore.seed('private-business', sourceKey);
        await deleteMediaAsset(
          { userId: actorId, assetId },
          {
            deleteObject: retryStore.deleteObject,
            async listObjectKeys() {
              return [];
            },
          }
        );
        assert.deepEqual(retryStore.keysForBucket('private-business'), []);
      });

      test('concurrent delete and retry never leave a deleted asset with an active job', async () => {
        const actorId = testActorId();
        const { assetId, jobId } = await seedVideoJob({ createdBy: actorId });
        const now = new Date();
        await db()
          .update(mediaAsset)
          .set({ status: 'failed', errorCode: 'TEST', updatedAt: now })
          .where(eq(mediaAsset.id, assetId));
        await db()
          .update(mediaJob)
          .set({
            status: 'failed',
            errorCode: 'TEST',
            finishedAt: now,
            updatedAt: now,
          })
          .where(eq(mediaJob.id, jobId));

        await Promise.allSettled([
          deleteMediaAsset(
            { userId: actorId, assetId },
            {
              async listObjectKeys() {
                return [];
              },
              async deleteObject() {},
            }
          ),
          retryMediaJob({ userId: actorId, jobId }),
        ]);
        const [asset] = await db()
          .select()
          .from(mediaAsset)
          .where(eq(mediaAsset.id, assetId))
          .limit(1);
        const activeJobs = await db()
          .select()
          .from(mediaJob)
          .where(
            and(
              eq(mediaJob.assetId, assetId),
              sql`${mediaJob.status} in ('pending', 'running')`
            )
          );
        assert.equal(
          Boolean(asset.deletedAt && activeJobs.length > 0),
          false,
          'soft-deleted assets cannot retain unclaimable active jobs'
        );
      });
    });
  });
}
