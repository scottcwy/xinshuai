/**
 * 媒体处理中任务取消契约（docs/specs/media-task-cancel-v1.md）。
 *
 * 服务端：管理端/作业端取消接口、事务语义（failed + MEDIA_JOB_CANCELLED、
 * 清租约/nextAttemptAt、不进入自动重试、清 manifestKey、审计、对象清理补偿）、
 * 幂等与竞态；Worker 侧复用租约心跳：renew 失败 → abort → 本地 ffmpeg 被杀。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('admin cancel-processing route requires media.write and calls the service', async () => {
  const route = await read(
    'src/routes/api/admin/media-assets/$assetId/cancel-processing.ts'
  );
  assert.match(route, /handlers: \{ POST \}/);
  assert.match(route, /requirePermission\(request, 'media\.write'\)/);
  assert.match(route, /cancelMediaAssetProcessing/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(route, /mediaManagementErrorResponse/);
});

test('learner cancel-processing route requires a session and calls the service', async () => {
  const route = await read(
    'src/routes/api/me/assignments/$assignmentId/media/$assetId/cancel-processing.ts'
  );
  assert.match(route, /handlers: \{ POST \}/);
  assert.match(route, /requireActiveSessionUser/);
  assert.match(route, /cancelAssignmentMediaProcessing/);
  assert.match(route, /assignmentErrorResponse/);
});

test('cancel transaction marks job and asset failed with MEDIA_JOB_CANCELLED and never retries', async () => {
  const service = await read('src/modules/media/management-service.ts');
  const cancelTx = service.slice(
    service.indexOf(
      'export async function cancelProcessingMediaAssetInTransaction'
    ),
    service.indexOf('export async function cancelMediaAssetProcessing')
  );

  // job -> failed + errorCode + 清租约/nextAttemptAt + finishedAt（不进入自动重试）
  assert.match(cancelTx, /status: 'failed'/);
  assert.match(cancelTx, /MEDIA_JOB_CANCELLED/);
  assert.match(cancelTx, /leaseOwner: null/);
  assert.match(cancelTx, /leaseExpiresAt: null/);
  assert.match(cancelTx, /nextAttemptAt: null/);
  assert.match(cancelTx, /finishedAt: now/);
  assert.match(
    cancelTx,
    /inArray\(mediaJob\.status, \['pending', 'running'\]\)/
  );

  // asset -> failed + 同 errorCode + 清 manifestKey
  assert.match(cancelTx, /manifestKey: null/);
  assert.match(cancelTx, /eq\(mediaAsset\.status, 'processing'\)/);

  // 审计
  assert.match(cancelTx, /media\.video\.cancel_processing/);
  assert.match(cancelTx, /writeAuditLogInTransaction/);
});

test('cancel is idempotent for failed+MEDIA_JOB_CANCELLED and conflicts otherwise', async () => {
  const service = await read('src/modules/media/management-service.ts');
  const cancelTx = service.slice(
    service.indexOf(
      'export async function cancelProcessingMediaAssetInTransaction'
    ),
    service.indexOf('export async function reportMediaStorageCleanupFailure')
  );

  // 幂等：failed + MEDIA_JOB_CANCELLED 不再写审计，但仍返回资产供对象清理补偿
  assert.match(
    cancelTx,
    /input\.asset\.status === 'failed' &&\s*input\.asset\.errorCode === MEDIA_JOB_CANCELLED/
  );
  assert.match(cancelTx, /return \{ asset: input\.asset \}/);
  // 其他终态（如 ready）返回 MEDIA_STATE_CONFLICT
  assert.match(cancelTx, /input\.asset\.status !== 'processing'/);
  assert.match(cancelTx, /MEDIA_STATE_CONFLICT/);
});

test('cancel runs storage cleanup on every call, including idempotent retries', async () => {
  const service = await read('src/modules/media/management-service.ts');
  const adminCancel = service.slice(
    service.indexOf('export async function cancelMediaAssetProcessing'),
    service.indexOf('async function findMediaReference')
  );
  const learnerCancel = await read('src/modules/media/assignment-upload.ts');
  const learnerSlice = learnerCancel.slice(
    learnerCancel.indexOf(
      'export async function cancelAssignmentMediaProcessing'
    ),
    learnerCancel.indexOf('async function isAssetReferenced')
  );

  // 事务后无条件调用 deleteMediaAssetStorage（无 cancelled 门控），幂等重试也能补偿
  assert.match(adminCancel, /\.for\('update'\)/);
  assert.match(adminCancel, /deleteMediaAssetStorage\(asset, cleanupStore\)/);
  assert.doesNotMatch(adminCancel, /cancelled\.cancelled/);
  assert.match(
    adminCancel,
    /reportMediaStorageCleanupFailure\(asset\.id, error\)/
  );
  assert.match(adminCancel, /MEDIA_STORAGE_CLEANUP_FAILED/);
  assert.match(learnerSlice, /deleteMediaAssetStorage\(asset\)/);
  assert.doesNotMatch(learnerSlice, /cancelled\.cancelled/);
  assert.match(
    learnerSlice,
    /reportMediaStorageCleanupFailure\(asset\.id, error\)/
  );
});

test('learner cancel only allows the owner user', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const learnerCancel = service.slice(
    service.indexOf('export async function cancelAssignmentMediaProcessing'),
    service.indexOf('async function isAssetReferenced')
  );
  assert.match(learnerCancel, /ownerUserId !== input\.actorId/);
  assert.match(learnerCancel, /NOT_FOUND/);
  assert.match(learnerCancel, /deleteMediaAssetStorage\(asset\)/);
});

test('in-flight worker aborts within one lease heartbeat when the lease is revoked', async () => {
  const worker = await read('src/modules/media/worker.ts');

  // renewMediaJobLease 失败 → leaseError 记录 + taskController.abort()
  const leaseLoop = worker.slice(
    worker.indexOf('leaseTimer = setInterval'),
    worker.indexOf('const assertLease')
  );
  assert.match(leaseLoop, /renewMediaJobLease/);
  assert.match(leaseLoop, /leaseError \|\|= error/);
  assert.match(leaseLoop, /taskController\.abort\(\)/);
  assert.match(leaseLoop, /MEDIA_WORKER_HEARTBEAT_INTERVAL_MS/);

  // abort 传播到本地 ffmpeg（SIGKILL）
  const ffmpegRunner = worker.slice(
    worker.indexOf('export const runFfmpeg'),
    worker.indexOf('type WorkerObjectStore')
  );
  assert.match(ffmpegRunner, /signal\?\.addEventListener\('abort', abort/);
  assert.match(ffmpegRunner, /child\.kill\('SIGKILL'\)/);

  // 取消后的 failMediaJob 因租约/状态冲突不覆盖取消结果
  const processHandler = worker.slice(
    worker.indexOf('export async function processNextMediaJob'),
    worker.indexOf('export const MEDIA_WORKER_CLEANUP_INTERVAL_MS')
  );
  assert.match(processHandler, /isLeaseCoordinationError/);
});

test('cancel vs worker completion: completed ready assets conflict', async () => {
  // 竞态以数据库事务为准：cancel 事务只接受 processing 资产；Worker completeMediaJob
  // 已把资产置 ready 后，cancel 事务的 processing 条件失败 → MEDIA_STATE_CONFLICT。
  const [service, worker] = await Promise.all([
    read('src/modules/media/management-service.ts'),
    read('src/modules/media/worker.ts'),
  ]);
  const cancelTx = service.slice(
    service.indexOf(
      'export async function cancelProcessingMediaAssetInTransaction'
    ),
    service.indexOf('export async function cancelMediaAssetProcessing')
  );
  assert.match(cancelTx, /eq\(mediaAsset\.status, 'processing'\)/);
  const complete = worker.slice(
    worker.indexOf('async function completeMediaJob'),
    worker.indexOf('async function failMediaJob')
  );
  assert.match(complete, /status: 'ready'/);
  assert.match(complete, /MEDIA_STATE_CONFLICT/);
});

test('cancel does not introduce a new status enum and reuses failed', async () => {
  const [policy, service] = await Promise.all([
    read('src/modules/media/policy.ts'),
    read('src/modules/media/management-service.ts'),
  ]);
  assert.doesNotMatch(policy, /'cancelled'/);
  assert.match(policy, /MEDIA_JOB_CANCELLED = 'MEDIA_JOB_CANCELLED'/);
  assert.match(service, /MEDIA_JOB_CANCELLED/);
});
