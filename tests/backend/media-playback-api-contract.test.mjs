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

test('frozen playback token and manifest routes exist for all scopes', async () => {
  const paths = [
    'src/routes/api/me/lessons/$lessonId/playback-token.ts',
    'src/routes/api/me/playback/$playbackToken/manifest[.]m3u8.ts',
    'src/routes/api/admin/media-assets/$assetId/playback-token.ts',
    'src/routes/api/admin/media-playback/$playbackToken/manifest[.]m3u8.ts',
    'src/routes/api/public/portfolio/$caseId/playback-token.ts',
    'src/routes/api/public/portfolio-playback/$playbackToken/manifest[.]m3u8.ts',
  ];
  await Promise.all(paths.map(exists));
});

test('playback token routes use scoped signing and do not use Bearer auth', async () => {
  const [me, admin, portfolio, service] = await Promise.all([
    read('src/routes/api/me/lessons/$lessonId/playback-token.ts'),
    read('src/routes/api/admin/media-assets/$assetId/playback-token.ts'),
    read('src/routes/api/public/portfolio/$caseId/playback-token.ts'),
    read('src/modules/media/playback-service.ts'),
  ]);

  assert.match(me, /issueLearnerPlaybackToken/);
  assert.match(me, /requireActiveSessionUser/);
  assert.match(admin, /issueAdminPlaybackToken/);
  assert.match(admin, /requirePermission\(request, ['"]media\.read['"]\)/);
  assert.match(portfolio, /issuePublicPortfolioPlaybackToken/);
  assert.match(service, /signMePlaybackToken/);
  assert.match(service, /signAdminPlaybackToken/);
  assert.match(service, /signPublicPlaybackToken/);
  assert.doesNotMatch(me, /Authorization|Bearer/);
  assert.doesNotMatch(admin, /Authorization|Bearer/);
  assert.doesNotMatch(portfolio, /Authorization|Bearer/);
});

test('manifest routes recheck session or published object state and rewrite private URLs', async () => {
  const [me, admin, portfolio, playback, service] = await Promise.all([
    read('src/routes/api/me/playback/$playbackToken/manifest[.]m3u8.ts'),
    read(
      'src/routes/api/admin/media-playback/$playbackToken/manifest[.]m3u8.ts'
    ),
    read(
      'src/routes/api/public/portfolio-playback/$playbackToken/manifest[.]m3u8.ts'
    ),
    read('src/modules/media/manifest.ts'),
    read('src/modules/media/playback-service.ts'),
  ]);

  assert.match(me, /requireActiveSessionUser/);
  assert.match(me, /getLearnerPlaybackManifest/);
  assert.match(admin, /requirePermission\(request, ['"]media\.read['"]\)/);
  assert.match(portfolio, /getPublicPortfolioPlaybackManifest/);
  assert.match(playback, /manifest|sign|getR2/);
  // HLS 分片签名有效期覆盖最长视频（24h，spec: media-processing-timeout-ttl-v1）。
  assert.match(playback, /24 \* 60 \* 60/);
  assert.match(service, /isActive/);
  assert.match(service, /lessonId/);
  assert.doesNotMatch(playback, /sourceKey.*resp|manifestKey.*resp/is);
});

test('playback rejects deleted assets and reconciles confirmed HLS damage', async () => {
  const service = await read('src/modules/media/playback-service.ts');
  assert.match(service, /asset\.deletedAt/);
  assert.match(service, /reconcileReadyVideoAsset/);
});

test('playback never hides a failed HLS reconciliation write', async () => {
  const { reconcileMissingPlaybackAsset } =
    await import('../../src/modules/media/playback-service.ts');
  assert.equal(typeof reconcileMissingPlaybackAsset, 'function');

  const persistenceError = new Error('database unavailable');
  await assert.rejects(
    reconcileMissingPlaybackAsset({ id: 'asset-1' }, async () => {
      throw persistenceError;
    }),
    (error) => error === persistenceError
  );
});

test('playback token issuance never rewrites a reconciliation persistence error', async () => {
  const { assertAssetStorageReady } =
    await import('../../src/modules/media/playback-service.ts');
  assert.equal(typeof assertAssetStorageReady, 'function');

  const persistenceError = new Error('database unavailable');
  await assert.rejects(
    assertAssetStorageReady(
      {
        id: 'asset-1',
        kind: 'video',
        bucketClass: 'private-business',
        status: 'ready',
        sourceKey: 'media/source/asset-1/original.mp4',
        manifestKey: 'media/hls/asset-1/index.m3u8',
        deletedAt: null,
      },
      async () => {
        throw persistenceError;
      }
    ),
    (error) => error === persistenceError
  );
});

test('playback reconciles a ready asset before rejecting its null manifest key', async () => {
  const { assertAssetStorageReady } =
    await import('../../src/modules/media/playback-service.ts');
  let reconciled = false;
  await assert.rejects(
    assertAssetStorageReady(
      {
        id: 'asset-null-manifest',
        kind: 'video',
        bucketClass: 'private-business',
        status: 'ready',
        sourceKey: 'media/source/asset-null-manifest/original.mp4',
        manifestKey: null,
        deletedAt: null,
      },
      async (asset) => {
        reconciled = true;
        return { ...asset, status: 'failed' };
      }
    ),
    (error) => error?.code === 'MEDIA_NOT_READY'
  );
  assert.equal(reconciled, true);
});

test('playback storage verification runs outside authorization transactions', async () => {
  const service = await read('src/modules/media/playback-service.ts');
  const functionBody = (name, nextName) =>
    service.slice(
      service.indexOf(`export async function ${name}`),
      service.indexOf(nextName)
    );
  for (const [name, nextName] of [
    ['issueLearnerPlaybackToken', 'async function getReadyVideoAsset'],
    ['issueAdminPlaybackToken', 'export async function issuePublicPortfolio'],
    ['issuePublicPortfolioPlaybackToken', 'function verifyToken'],
    [
      'getLearnerPlaybackManifest',
      'export async function getAdminPlaybackManifest',
    ],
    ['getAdminPlaybackManifest', 'export async function getPublicPortfolio'],
    ['getPublicPortfolioPlaybackManifest', 'export { playbackErrorResponse'],
  ]) {
    const body = functionBody(name, nextName);
    assert.doesNotMatch(
      body,
      /return db\(\)\.transaction/,
      `${name} must close its authorization transaction before storage access`
    );
    assert.match(body, /assertAssetStorageReady/);
  }
  const learnerAccess = service.slice(
    service.indexOf('async function assertLearnerPlaybackAccess'),
    service.indexOf('export async function issueLearnerPlaybackToken')
  );
  assert.doesNotMatch(
    learnerAccess,
    /assertPlayableAsset|assertAssetStorageReady/
  );
});

test('media delete and retry serialize on the asset row before job state changes', async () => {
  const service = await read('src/modules/media/management-service.ts');
  const deleteBody = service.slice(
    service.indexOf('export async function deleteMediaAsset'),
    service.indexOf('async function getJobWithAsset')
  );
  assert.match(deleteBody, /\.for\(['"]update['"]\)/);
  assert.match(deleteBody, /deleteMediaAssetStorage\(deleted, cleanupStore\)/);
  assert.match(deleteBody, /MEDIA_STORAGE_CLEANUP_FAILED/);
});
