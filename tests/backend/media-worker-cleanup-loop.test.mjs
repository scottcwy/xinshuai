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
