import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

// ─── Heartbeat-driven healthcheck (no DB; injected adapters) ───────────────

const { checkMediaWorkerHealth } =
  await import('../../src/modules/media/worker.ts');

const NOW = new Date('2026-08-07T12:00:00.000Z');
const FRESH_AT = new Date(NOW.getTime() - 20_000);
const STALE_AT = new Date(NOW.getTime() - 5 * 60 * 1000);
const PROCESS_ALIVE = () => true;
const PROCESS_DEAD = () => false;

test('healthcheck fails when the worker process is not alive', async () => {
  const result = await checkMediaWorkerHealth({
    now: NOW,
    isProcessAlive: PROCESS_DEAD,
    readHeartbeat: async () => ({
      lastSeenAt: FRESH_AT,
      metadataJson: JSON.stringify({ loopAt: FRESH_AT.getTime() }),
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'MEDIA_WORKER_PROCESS_NOT_ALIVE');
});

test('healthcheck fails when the heartbeat row is missing', async () => {
  const result = await checkMediaWorkerHealth({
    now: NOW,
    isProcessAlive: PROCESS_ALIVE,
    readHeartbeat: async () => null,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'MEDIA_WORKER_HEARTBEAT_MISSING');
});

test('healthcheck fails when the heartbeat is stale', async () => {
  const result = await checkMediaWorkerHealth({
    now: NOW,
    isProcessAlive: PROCESS_ALIVE,
    readHeartbeat: async () => ({
      lastSeenAt: STALE_AT,
      metadataJson: JSON.stringify({ loopAt: STALE_AT.getTime() }),
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'MEDIA_WORKER_HEARTBEAT_STALE');
});

test('healthcheck fails when the idle consume loop stopped ticking', async () => {
  const result = await checkMediaWorkerHealth({
    now: NOW,
    isProcessAlive: PROCESS_ALIVE,
    readHeartbeat: async () => ({
      lastSeenAt: FRESH_AT,
      metadataJson: JSON.stringify({ loopAt: STALE_AT.getTime() }),
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'MEDIA_WORKER_LOOP_STALE');
});

test('healthcheck passes while a task is in flight with a fresh heartbeat', async () => {
  const result = await checkMediaWorkerHealth({
    now: NOW,
    isProcessAlive: PROCESS_ALIVE,
    readHeartbeat: async () => ({
      lastSeenAt: FRESH_AT,
      metadataJson: JSON.stringify({
        busy: true,
        jobId: 'job-in-flight',
        loopAt: STALE_AT.getTime(),
      }),
    }),
  });
  assert.equal(result.ok, true);
});

test('healthcheck passes when process, heartbeat, and loop tick are fresh', async () => {
  const result = await checkMediaWorkerHealth({
    now: NOW,
    isProcessAlive: PROCESS_ALIVE,
    readHeartbeat: async () => ({
      lastSeenAt: FRESH_AT,
      metadataJson: JSON.stringify({ loopAt: FRESH_AT.getTime() }),
    }),
  });
  assert.equal(result.ok, true);
});

// ─── Compose lifecycle contract (requirement 6 & 7) ────────────────────────

test('compose restarts an abnormally exiting media worker', async () => {
  const compose = await read('compose.prodlike.yml');
  const workerBlock = compose.slice(
    compose.indexOf('  media-worker:'),
    compose.indexOf('  caddy:')
  );
  assert.match(workerBlock, /restart:\s*unless-stopped/);
  assert.match(workerBlock, /stop_grace_period:\s*30m/);
});

test('compose healthcheck proves heartbeat freshness, not only PID', async () => {
  const compose = await read('compose.prodlike.yml');
  const workerBlock = compose.slice(
    compose.indexOf('  media-worker:'),
    compose.indexOf('  caddy:')
  );
  assert.match(workerBlock, /media-healthcheck\.ts/);
  assert.doesNotMatch(workerBlock, /process\.kill\(1,\s*0\)/);
  assert.match(workerBlock, /interval:\s*30s/);
});

test('worker heartbeat metadata carries loop liveness for the healthcheck', async () => {
  const [worker, entrypoint] = await Promise.all([
    read('src/modules/media/worker.ts'),
    read('src/workers/media-healthcheck.ts'),
  ]);
  assert.match(worker, /MEDIA_WORKER_HEARTBEAT_STALE_MS/);
  assert.match(worker, /loopAt/);
  assert.match(worker, /busy:\s*true/);
  assert.match(worker, /MEDIA_WORKER_LOOP_STALE/);
  assert.match(entrypoint, /checkMediaWorkerHealth/);
  assert.match(entrypoint, /process\.exit\(1\)/);
});
