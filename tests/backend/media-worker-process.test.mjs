import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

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
