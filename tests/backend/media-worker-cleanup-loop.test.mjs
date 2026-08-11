import assert from 'node:assert/strict';
// ─── 崩溃残留清理（media-worker-size-budget-v1 §5） ─────────────────────────

import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('media worker runs the assignment-media cleanup on an interval without external cron', async () => {
  const { runMediaWorker } = await import('../../src/modules/media/worker.ts');

  const controller = new AbortController();
  const cleanupCalls = [];
  const runCleanup = async (input) => {
    cleanupCalls.push(input.now);
    return { errors: [] };
  };
  const processNextJob = async () => {
    // Abort shortly after the first cleanup tick has a chance to run.
    if (cleanupCalls.length >= 1) controller.abort();
    return false;
  };

  await runMediaWorker({
    workerId: 'cleanup-test',
    pollIntervalMs: 1,
    cleanupIntervalMs: 1,
    processNextJob,
    runCleanup,
    upsertHeartbeat: async () => undefined,
    signal: controller.signal,
  });

  assert.ok(cleanupCalls.length >= 1, 'cleanup must run at least once');
});

test('media worker survives cleanup failures and retries on the next interval', async () => {
  const { runMediaWorker } = await import('../../src/modules/media/worker.ts');

  const controller = new AbortController();
  let cleanupAttempts = 0;
  const runCleanup = async () => {
    cleanupAttempts += 1;
    if (cleanupAttempts === 1) throw new Error('boom');
    return { errors: [] };
  };
  const processNextJob = async () => {
    if (cleanupAttempts >= 2) controller.abort();
    return false;
  };

  await runMediaWorker({
    workerId: 'cleanup-failure-test',
    pollIntervalMs: 1,
    cleanupIntervalMs: 1,
    processNextJob,
    runCleanup,
    upsertHeartbeat: async () => undefined,
    signal: controller.signal,
  });

  assert.equal(cleanupAttempts, 2, 'worker must retry cleanup after failure');
});

test('single task exception does not stop the consume loop', async () => {
  const { runMediaWorker } = await import('../../src/modules/media/worker.ts');

  const controller = new AbortController();
  let calls = 0;
  let sawSignal = null;
  const processNextJob = async (input) => {
    calls += 1;
    sawSignal = input.signal;
    if (calls === 1) {
      throw Object.assign(new Error('transient task failure'), {
        code: 'MEDIA_TRANSCODE_FAILED',
      });
    }
    controller.abort();
    return true;
  };

  await runMediaWorker({
    workerId: 'task-failure-loop-test',
    pollIntervalMs: 1,
    cleanupIntervalMs: 1,
    processNextJob,
    runCleanup: async () => ({ errors: [] }),
    upsertHeartbeat: async () => undefined,
    signal: controller.signal,
  });

  assert.equal(calls, 2, 'worker must keep consuming after a task exception');
  assert.equal(
    sawSignal,
    controller.signal,
    'consume loop must forward the worker signal to the job poller'
  );
});

test('worker signal is forwarded to the job poller for in-flight abort', async () => {
  const { runMediaWorker } = await import('../../src/modules/media/worker.ts');

  const controller = new AbortController();
  const seen = [];
  await runMediaWorker({
    workerId: 'signal-forward-test',
    pollIntervalMs: 1,
    cleanupIntervalMs: 1,
    processNextJob: async ({ signal }) => {
      seen.push(signal);
      controller.abort();
      return false;
    },
    runCleanup: async () => ({ errors: [] }),
    upsertHeartbeat: async () => undefined,
    signal: controller.signal,
  });

  assert.equal(seen.length >= 1, true);
  assert.equal(seen[0], controller.signal);
});

const OLD = new Date('2026-08-01T00:00:00.000Z');
const FRESH = new Date('2026-08-11T12:00:00.000Z');

test('daily cleanup removes >24h worker and multipart residue but keeps fresh files', async () => {
  const { cleanupMediaTempResidue } =
    await import('../../src/modules/media/worker.ts');
  const tempDir = await mkdtemp(join(tmpdir(), 'media-residue-test-'));
  try {
    const staleWorkerDir = join(tempDir, 'worker-asset-stale-abc123');
    const freshWorkerDir = join(tempDir, 'worker-asset-fresh-def456');
    const staleUpload = join(
      tempDir,
      'upload-11111111-2222-3333-4444-555555555555.tmp'
    );
    const freshUpload = join(
      tempDir,
      'upload-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.tmp'
    );
    const unrelated = join(tempDir, 'unrelated.txt');
    await mkdir(staleWorkerDir);
    await mkdir(freshWorkerDir);
    await writeFile(staleUpload, 'stale');
    await writeFile(freshUpload, 'fresh');
    await writeFile(unrelated, 'unrelated');
    await Promise.all([
      utimes(staleWorkerDir, OLD, OLD),
      utimes(freshWorkerDir, FRESH, FRESH),
      utimes(staleUpload, OLD, OLD),
      utimes(freshUpload, FRESH, FRESH),
      utimes(unrelated, OLD, OLD),
    ]);

    const { readdir, stat } = await import('node:fs/promises');
    const result = await cleanupMediaTempResidue({
      now: FRESH,
      tempDir,
      reportDiskPressure: async () => undefined,
    });
    assert.deepEqual(result.errors, []);

    const remaining = await readdir(tempDir);
    assert.ok(
      !remaining.includes('worker-asset-stale-abc123'),
      'stale worker dir must be removed'
    );
    assert.ok(
      remaining.includes('worker-asset-fresh-def456'),
      'fresh worker dir must be kept'
    );
    assert.ok(
      !remaining.includes('upload-11111111-2222-3333-4444-555555555555.tmp'),
      'stale multipart temp must be removed'
    );
    assert.ok(
      remaining.includes('upload-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.tmp'),
      'fresh multipart temp must be kept'
    );
    assert.ok(
      remaining.includes('unrelated.txt'),
      'unrelated files must be kept'
    );
    assert.equal(remaining.length, 3);
    await stat(freshWorkerDir);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('temp disk pressure below threshold writes a system alert', async () => {
  const { cleanupMediaTempResidue } =
    await import('../../src/modules/media/worker.ts');
  const tempDir = await mkdtemp(join(tmpdir(), 'media-pressure-test-'));
  try {
    let reported = null;
    const result = await cleanupMediaTempResidue({
      now: FRESH,
      tempDir,
      readDiskSpace: async () => 0,
      reportDiskPressure: async (input) => {
        reported = input;
      },
    });
    assert.deepEqual(result.errors, []);
    assert.ok(reported, 'disk pressure must be reported');
    assert.equal(reported.tempDir, tempDir);
    assert.equal(
      reported.thresholdBytes,
      21 * 1024 * 1024 * 1024,
      'alert threshold must be 21GB'
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
