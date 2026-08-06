import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { runFfmpeg } from '../../src/modules/media/worker.ts';
import * as mediaWorkerProcess from '../../src/workers/media.ts';

test('media worker aborts cleanly when the process receives SIGTERM', async () => {
  assert.equal(
    typeof mediaWorkerProcess.runMediaWorkerProcess,
    'function',
    'worker entrypoint must expose signal-aware process coordination'
  );

  const signalTarget = new EventEmitter();
  let receivedSignal;
  let cleanedUp = false;
  const worker = mediaWorkerProcess.runMediaWorkerProcess({
    signalTarget,
    cleanup: async () => {
      cleanedUp = true;
    },
    runWorker: async ({ signal }) => {
      receivedSignal = signal;
      await new Promise((resolve) =>
        signal.addEventListener('abort', resolve, { once: true })
      );
    },
  });

  signalTarget.emit('SIGTERM');
  await worker;

  assert.equal(receivedSignal.aborted, true);
  assert.equal(cleanedUp, true);
  assert.equal(signalTarget.listenerCount('SIGTERM'), 0);
  assert.equal(signalTarget.listenerCount('SIGINT'), 0);
});

test('runFfmpeg clears its timer when the task is already aborted', async () => {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  let trackedTimer;
  let timerCleared = false;

  globalThis.setTimeout = (callback, delay, ...args) => {
    trackedTimer = originalSetTimeout(callback, delay, ...args);
    return trackedTimer;
  };
  globalThis.clearTimeout = (timer) => {
    if (timer === trackedTimer) timerCleared = true;
    return originalClearTimeout(timer);
  };

  try {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      runFfmpeg({
        ffmpegPath: process.execPath,
        args: [],
        timeoutMs: 5_000,
        signal: controller.signal,
      }),
      (error) => error?.code === 'MEDIA_WORKER_TIMEOUT'
    );
    assert.equal(timerCleared, true);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});
