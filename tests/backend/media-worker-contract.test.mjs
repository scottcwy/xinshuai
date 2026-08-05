import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('media worker has an independent long-running command', async () => {
  const packageJson = JSON.parse(await read('package.json'));
  assert.equal(packageJson.scripts['worker:media'], 'tsx src/workers/media.ts');

  const worker = await read('src/workers/media.ts');
  assert.match(worker, /runMediaWorker/);
  const implementation = await read('src/modules/media/worker.ts');
  assert.match(implementation, /claimNextMediaJob/);
  assert.match(implementation, /MEDIA_WORKER_CONCURRENCY/);
});

test('media worker claims jobs with PostgreSQL row locking and a lease', async () => {
  const worker = await read('src/modules/media/worker.ts');
  assert.match(worker, /FOR UPDATE SKIP LOCKED|skipLocked/);
  assert.match(worker, /leaseOwner/);
  assert.match(worker, /leaseExpiresAt/);
  assert.match(worker, /workerHeartbeat/);
  assert.match(worker, /MEDIA_WORKER_LEASE_TTL_MS/);
  assert.match(worker, /FOR UPDATE SKIP LOCKED|skipLocked/);
  assert.match(worker, /renewMediaJobLease/);
  assert.match(worker, /setInterval/);
});

test('media worker keeps one FFmpeg task in flight and uses bounded retries', async () => {
  const worker = await read('src/modules/media/worker.ts');
  assert.match(worker, /MEDIA_WORKER_CONCURRENCY\s*=\s*1/);
  assert.match(worker, /MEDIA_MAX_JOB_ATTEMPTS/);
  assert.match(worker, /transcode|ffmpeg/i);
  assert.match(worker, /media_failure/);
  assert.match(worker, /MEDIA_RETRY_EXHAUSTED/);
});

test('media worker probes source dimensions and frame rate before building FFmpeg args', async () => {
  const worker = await read('src/modules/media/worker.ts');
  assert.match(worker, /ffprobe|Ffprobe|probeVideo/i);
  assert.match(worker, /sourceWidth/);
  assert.match(worker, /sourceHeight/);
  assert.match(worker, /sourceFps/);
  assert.match(
    worker,
    /buildFfmpegArgs\(\{[\s\S]*sourceWidth: probe\.sourceWidth/
  );
});

test('media worker records heartbeat and does not expose private lease ownership', async () => {
  const worker = await read('src/modules/media/worker.ts');
  assert.match(worker, /upsert|onConflictDoUpdate/);
  assert.match(worker, /lastSeenAt/);
  assert.match(worker, /leaseOwner/);
  const api = await read('docs/backend/API.md');
  assert.match(api, /不返回 `leaseOwner`/);
});

test('media worker keeps failed asset state aligned and surfaces coordination errors', async () => {
  const worker = await read('src/modules/media/worker.ts');
  const failureHandler = worker.slice(
    worker.indexOf('async function failMediaJob'),
    worker.indexOf('export type ProcessMediaWorkerInput')
  );
  const processHandler = worker.slice(
    worker.indexOf('export async function processNextMediaJob'),
    worker.indexOf('export const MEDIA_WORKER_CLEANUP_INTERVAL_MS')
  );

  assert.match(failureHandler, /manifestKey:\s*null/);
  assert.match(
    failureHandler,
    /status:\s*finalFailure \? 'failed' : 'processing'/
  );
  assert.doesNotMatch(processHandler, /failMediaJob\([\s\S]*?\.catch\(/);
});

test('media worker clears stale asset errors when re-claiming a retry', async () => {
  const worker = await read('src/modules/media/worker.ts');
  const claimHandler = worker.slice(
    worker.indexOf('export async function claimNextMediaJob'),
    worker.indexOf('export async function renewMediaJobLease')
  );

  assert.match(
    claimHandler,
    /const \[asset\] = await tx\s+\.update\(mediaAsset\)\s+\.set\(\{\s*(?:manifestKey: null,\s*)?errorCode: null,\s*errorMessage: null/
  );
});

test('media worker isolates HLS output per lease attempt and fences completion', async () => {
  const worker = await read('src/modules/media/worker.ts');
  const uploadHandler = worker.slice(
    worker.indexOf('async function uploadHlsOutput'),
    worker.indexOf('async function completeMediaJob')
  );
  const completionHandler = worker.slice(
    worker.indexOf('async function completeMediaJob'),
    worker.indexOf('async function failMediaJob')
  );
  const processHandler = worker.slice(
    worker.indexOf('export async function processNextMediaJob'),
    worker.indexOf('export const MEDIA_WORKER_CLEANUP_INTERVAL_MS')
  );

  assert.match(uploadHandler, /jobId/);
  assert.match(uploadHandler, /attempt/);
  assert.match(uploadHandler, /mediaJobManifestObjectKey/);
  assert.match(uploadHandler, /uploadedKeys/);
  assert.match(
    completionHandler,
    /gte\(mediaJob\.leaseExpiresAt, input\.now\)/
  );
  assert.match(processHandler, /claimed\.job\.id/);
  assert.match(processHandler, /isLeaseCoordinationError/);
});

test('daily worker cleanup includes soft-deleted management media', async () => {
  const worker = await read('src/modules/media/worker.ts');
  assert.match(worker, /cleanupDeletedMediaAssets/);
  assert.match(worker, /defaultMediaCleanup/);
});

test('FFprobe dependency failures are distinct from invalid video streams', async () => {
  const [worker, upload, resp] = await Promise.all([
    read('src/modules/media/worker.ts'),
    read('src/modules/media/upload-service.ts'),
    read('src/lib/resp.ts'),
  ]);
  assert.match(worker, /MEDIA_FFPROBE_UNAVAILABLE/);
  assert.match(upload, /MEDIA_FFPROBE_UNAVAILABLE/);
  assert.match(resp, /MEDIA_FFPROBE_UNAVAILABLE:\s*503/);
});
