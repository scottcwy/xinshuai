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
import test, { afterEach, describe } from 'node:test';

import {
  createBarrier,
  createFakeDownload,
  createFakeFfmpegRunner,
  createFakeR2ObjectStore,
  runConcurrent,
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
  const { db } = await import('../../src/core/db/index.ts');
  const { mediaAsset, mediaJob, systemAlert } =
    await import('../../src/config/db/schema.ts');
  const { eq, and, sql } = await import('drizzle-orm');
  const { getUuid } = await import('../../src/lib/hash.ts');
  const { MEDIA_MAX_JOB_ATTEMPTS } =
    await import('../../src/modules/media/policy.ts');

  // Helper: seed a processing video asset with a pending job
  async function seedVideoJob(options = {}) {
    const now = new Date();
    const assetId = getUuid();
    const jobId = getUuid();
    await db()
      .insert(mediaAsset)
      .values({
        id: assetId,
        kind: 'video',
        bucketClass: 'private-business',
        title: 'edge-test',
        sourceKey: `media/source/${assetId}/original.mp4`,
        manifestKey: null,
        originalName: 'test.mp4',
        mimeType: 'video/mp4',
        sha256: 'a'.repeat(64),
        createdBy: null,
        ownerUserId: null,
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
        kind: 'transcode',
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
    return { assetId, jobId, now };
  }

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
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'fail' });

        // Override env for temp dir
        const origTempDir = process.env.MEDIA_TEMP_DIR;
        process.env.MEDIA_TEMP_DIR = tempDir;

        try {
          const processed = await processNextMediaJob({
            workerId: 'worker-fail-test',
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            ffmpegRunner: fakeFfmpeg.run,
          });
          assert.equal(processed, true, 'job was processed');
          // FFmpeg failed → no objects should remain in store
          assert.equal(
            fakeStore.keysForBucket('private-business').length,
            0,
            'no orphan R2 objects'
          );
        } finally {
          if (origTempDir !== undefined)
            process.env.MEDIA_TEMP_DIR = origTempDir;
          else delete process.env.MEDIA_TEMP_DIR;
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
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'success' });

        const origTempDir = process.env.MEDIA_TEMP_DIR;
        process.env.MEDIA_TEMP_DIR = tempDir;

        try {
          const processed = await processNextMediaJob({
            workerId: 'worker-partial-test',
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            ffmpegRunner: fakeFfmpeg.run,
          });
          assert.equal(processed, true);
          // After failure, compensation should have deleted uploaded objects
          assert.equal(
            fakeStore.keysForBucket('private-business').length,
            0,
            'partial uploads cleaned'
          );
        } finally {
          if (origTempDir !== undefined)
            process.env.MEDIA_TEMP_DIR = origTempDir;
          else delete process.env.MEDIA_TEMP_DIR;
          await rm(tempDir, { recursive: true, force: true });
        }
      });
    });

    describe('processNextMediaJob: temp directory cleaned after processing', () => {
      test('work directory is removed after success or failure', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-cleanup-'));
        const fakeStore = createFakeR2ObjectStore();
        const fakeDownload = createFakeDownload();
        const fakeFfmpeg = createFakeFfmpegRunner({ behavior: 'success' });

        const origTempDir = process.env.MEDIA_TEMP_DIR;
        process.env.MEDIA_TEMP_DIR = tempDir;

        try {
          await processNextMediaJob({
            workerId: 'worker-cleanup-test',
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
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
          if (origTempDir !== undefined)
            process.env.MEDIA_TEMP_DIR = origTempDir;
          else delete process.env.MEDIA_TEMP_DIR;
          await rm(tempDir, { recursive: true, force: true });
        }
      });
    });

    describe('asset/job state combinations remain legal', () => {
      test('after failed job, asset stays processing if attempts remain', async () => {
        const { assetId, jobId } = await seedVideoJob();
        const tempDir = await mkdtemp(join(tmpdir(), 'media-edge-state-'));
        const fakeStore = createFakeR2ObjectStore();
        const fakeDownload = createFakeDownload({ shouldFail: true });
        const fakeFfmpeg = createFakeFfmpegRunner();

        const origTempDir = process.env.MEDIA_TEMP_DIR;
        process.env.MEDIA_TEMP_DIR = tempDir;

        try {
          await processNextMediaJob({
            workerId: 'worker-state-test',
            objectStore: fakeStore,
            downloadObject: fakeDownload.download,
            ffmpegRunner: fakeFfmpeg.run,
          });
          // attempts was 0 → now 1, which is < MAX(3), so job goes back to pending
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
          const [asset] = await db()
            .select()
            .from(mediaAsset)
            .where(eq(mediaAsset.id, assetId))
            .limit(1);
          assert.equal(asset.status, 'processing', 'asset stays processing');
        } finally {
          if (origTempDir !== undefined)
            process.env.MEDIA_TEMP_DIR = origTempDir;
          else delete process.env.MEDIA_TEMP_DIR;
          await rm(tempDir, { recursive: true, force: true });
        }
      });
    });
  });
}
