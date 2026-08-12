import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

async function exists(path) {
  await access(new URL(path, root));
}

async function read(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('media management routes expose the frozen read, patch, delete, and job boundaries', async () => {
  await exists('src/routes/api/admin/media-assets/index.ts');
  await exists('src/routes/api/admin/media-assets/$assetId.ts');
  await exists('src/routes/api/admin/media-jobs/$jobId.ts');
  await exists('src/routes/api/admin/media-jobs/$jobId/retry.ts');
  await exists('src/routes/api/admin/media-jobs/index.ts');

  const [assetIndex, assetDetail, jobIndex, jobDetail, jobRetry] =
    await Promise.all([
      read('src/routes/api/admin/media-assets/index.ts'),
      read('src/routes/api/admin/media-assets/$assetId.ts'),
      read('src/routes/api/admin/media-jobs/index.ts'),
      read('src/routes/api/admin/media-jobs/$jobId.ts'),
      read('src/routes/api/admin/media-jobs/$jobId/retry.ts'),
    ]);

  assert.match(assetIndex, /handlers:\s*\{[^}]*POST[^}]*GET/s);
  assert.match(assetIndex, /requirePermission\(request, ['"]media\.read['"]\)/);
  assert.match(assetDetail, /handlers:\s*\{[^}]*GET[^}]*PATCH[^}]*DELETE/s);
  assert.match(
    assetDetail,
    /requirePermission\(request, ['"]media\.write['"]\)/
  );
  assert.match(jobDetail, /handlers:\s*\{[^}]*GET/s);
  assert.match(jobDetail, /media-jobs/);
  assert.match(jobIndex, /handlers:\s*\{[^}]*GET/s);
  assert.match(jobIndex, /listAdminMediaJobs/);
  assert.match(jobRetry, /handlers:\s*\{[^}]*POST/s);
  assert.match(jobRetry, /retryMediaJob/);
});

test('media management service exposes object-scoped list, mutation, and job operations', async () => {
  const service = await read('src/modules/media/management-service.ts');
  for (const name of [
    'listAdminMediaAssets',
    'getAdminMediaAsset',
    'updateMediaAssetTitle',
    'deleteMediaAsset',
    'listAdminMediaJobs',
    'getAdminMediaJob',
    'retryMediaJob',
  ]) {
    assert.match(service, new RegExp(`export async function ${name}\\b`));
  }
  assert.match(service, /courseTeacher/);
  assert.match(service, /createdBy/);
  assert.match(service, /RESOURCE_IN_USE/);
  assert.match(service, /MEDIA_ASSET_BUSY/);
  assert.match(service, /media\.asset_deleted/);
  assert.match(service, /media\.job_retried/);
  assert.match(service, /db\(\)\.transaction/);
});

test('media management responses never expose storage keys or lease ownership', async () => {
  const service = await read('src/modules/media/management-service.ts');
  assert.match(service, /sourceKey/);
  assert.match(service, /manifestKey/);
  assert.match(service, /leaseOwner/);
  assert.match(service, /delete.*sourceKey|sourceKey.*delete/s);
  assert.match(
    service,
    /leaseOwner.*undefined|delete.*leaseOwner|omit.*leaseOwner/s
  );
});

test('media job retry keeps historical jobs and creates a pending replacement', async () => {
  const service = await read('src/modules/media/management-service.ts');
  assert.match(service, /status, ['"]failed['"]/);
  assert.match(service, /status:\s*['"]processing['"]/);
  assert.match(service, /status:\s*['"]pending['"]/);
  assert.match(service, /MEDIA_JOB_STATE_CONFLICT/);
  assert.match(service, /active.*job|pending.*running/s);
});

test('media ready lists reconcile only the selected page before serialization', async () => {
  const service = await read('src/modules/media/management-service.ts');
  const listBody = service.slice(
    service.indexOf('export async function listAdminMediaAssets'),
    service.indexOf('export async function getAdminMediaAsset')
  );
  assert.match(listBody, /loadVerifiedMediaAssetPage/);
  assert.match(listBody, /reconcileReadyVideoAssetForList/);
  assert.match(listBody, /\.limit\(input\.pageSize\)/);
  assert.match(listBody, /\.offset\(\(input\.page - 1\) \* input\.pageSize\)/);
  const helperBody = service.slice(
    service.indexOf('export async function loadVerifiedMediaAssetPage'),
    service.indexOf('/** Deletes only objects')
  );
  const pagination = helperBody.indexOf('await input.loadPage()');
  const reconciliation = helperBody.indexOf('await reconcileReadyVideoAssets');
  assert.ok(
    reconciliation > pagination,
    'list reads must not scan every ready object before count/offset pagination'
  );
});

test('media detail locks the asset while reconciling HLS readiness', async () => {
  const service = await read('src/modules/media/management-service.ts');
  const detailBody = service.slice(
    service.indexOf('export async function getAdminMediaAsset'),
    service.indexOf('export async function updateMediaAssetTitle')
  );
  assert.match(detailBody, /getMediaAssetOrThrow\(tx, assetId, true\)/);
  assert.match(
    detailBody,
    /reconcileReadyVideoAssetForList\(asset, undefined, tx\)/
  );
});

test('media job retry clears stale database state before creating the replacement', async () => {
  const service = await read('src/modules/media/management-service.ts');
  const retry = service.slice(
    service.indexOf('export async function retryMediaJob')
  );
  assert.match(retry, /manifestKey:\s*null/);
  assert.match(retry, /replacementJobId/);
  assert.doesNotMatch(retry, /deleteMediaAssetStorage/);
});

test('media deletion removes the complete HLS prefix and has retryable cleanup', async () => {
  const [service, r2] = await Promise.all([
    read('src/modules/media/management-service.ts'),
    read('src/modules/media/r2.ts'),
  ]);
  const storageDelete = service.slice(
    service.indexOf('export async function deleteMediaAssetStorage'),
    service.indexOf('function activeRoleCondition')
  );
  assert.match(storageDelete, /listObjectKeys/);
  assert.match(storageDelete, /mediaManifestObjectKey/);
  assert.match(storageDelete, /hlsPrefix/);
  assert.match(storageDelete, /filter\(belongsToAsset\)/);
  assert.match(service, /export async function cleanupDeletedMediaAssets/);
  assert.match(r2, /export async function listR2ObjectKeys/);
});
