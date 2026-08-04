import assert from 'node:assert/strict';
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
