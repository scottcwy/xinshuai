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
  assert.match(playback, /15/);
  assert.match(service, /isActive/);
  assert.match(service, /lessonId/);
  assert.doesNotMatch(playback, /sourceKey.*resp|manifestKey.*resp/is);
});

test('playback rejects deleted assets and reconciles confirmed HLS damage', async () => {
  const service = await read('src/modules/media/playback-service.ts');
  assert.match(service, /asset\.deletedAt/);
  assert.match(service, /reconcileReadyVideoAsset/);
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
