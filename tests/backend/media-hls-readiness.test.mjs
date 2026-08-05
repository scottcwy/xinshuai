import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mediaManifestObjectKey,
  mediaSegmentObjectKey,
  mediaSourceObjectKey,
} from '../../src/modules/media/keys.ts';

const assetId = 'asset-hls-readiness';
const sourceKey = mediaSourceObjectKey(assetId, 'mp4');
const manifestKey = mediaManifestObjectKey(assetId);
const segmentKeys = [
  mediaSegmentObjectKey(assetId, 'segment-00000.ts'),
  mediaSegmentObjectKey(assetId, 'segment-00001.ts'),
];
const manifest = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXTINF:6.0,',
  'segment-00000.ts',
  '#EXTINF:4.0,',
  'segment-00001.ts',
  '#EXT-X-ENDLIST',
].join('\n');

function objectStore(keys) {
  const existing = new Set(keys);
  return {
    async headObject(input) {
      return existing.has(input.key);
    },
  };
}

async function assertHlsObjectSet(input) {
  const module = await import('../../src/modules/media/manifest.ts');
  assert.equal(
    typeof module.assertHlsObjectSet,
    'function',
    'manifest readiness must expose the shared object invariant'
  );
  return module.assertHlsObjectSet(input);
}

test('complete source, manifest, and referenced segments satisfy the HLS invariant', async () => {
  const segmentNames = await assertHlsObjectSet({
    assetId,
    sourceKey,
    manifestKey,
    manifest,
    objectStore: objectStore([sourceKey, manifestKey, ...segmentKeys]),
  });

  assert.deepEqual(segmentNames, ['segment-00000.ts', 'segment-00001.ts']);
});

test('a missing manifest fails the HLS invariant', async () => {
  await assert.rejects(
    assertHlsObjectSet({
      assetId,
      sourceKey,
      manifestKey,
      manifest,
      objectStore: objectStore([sourceKey, ...segmentKeys]),
    }),
    (error) => error?.code === 'MEDIA_HLS_OBJECT_MISSING'
  );
});

test('a missing referenced segment fails the HLS invariant', async () => {
  await assert.rejects(
    assertHlsObjectSet({
      assetId,
      sourceKey,
      manifestKey,
      manifest,
      objectStore: objectStore([sourceKey, manifestKey, segmentKeys[0]]),
    }),
    (error) => error?.code === 'MEDIA_HLS_OBJECT_MISSING'
  );
});

test('a database manifest key that is not the deterministic HLS key is rejected', async () => {
  await assert.rejects(
    assertHlsObjectSet({
      assetId,
      sourceKey,
      manifestKey: 'media/hls/another-asset/index.m3u8',
      manifest,
      objectStore: objectStore([sourceKey, manifestKey, ...segmentKeys]),
    }),
    (error) => error?.code === 'MEDIA_HLS_MANIFEST_KEY_INVALID'
  );
});

test('worker generations have disjoint traceable HLS object keys', async () => {
  const keys = await import('../../src/modules/media/keys.ts');
  assert.equal(typeof keys.mediaJobManifestObjectKey, 'function');
  assert.equal(typeof keys.mediaJobSegmentObjectKey, 'function');

  const first = keys.mediaJobManifestObjectKey(assetId, 'job-1', 1);
  const takeover = keys.mediaJobManifestObjectKey(assetId, 'job-1', 2);
  assert.equal(first, `media/hls/${assetId}/job-job-1/attempt-1/index.m3u8`);
  assert.equal(takeover, `media/hls/${assetId}/job-job-1/attempt-2/index.m3u8`);
  assert.notEqual(first, takeover);
  assert.equal(
    keys.mediaJobSegmentObjectKey(first, 'segment-00000.ts'),
    `media/hls/${assetId}/job-job-1/attempt-1/segment-00000.ts`
  );
});

test('manifest rewriting signs segments from the stored manifest generation', async () => {
  const { rewriteHlsManifest } =
    await import('../../src/modules/media/manifest.ts');
  const generationManifest = `media/hls/${assetId}/job-job-1/attempt-2/index.m3u8`;
  const signedKeys = [];
  await rewriteHlsManifest({
    manifest,
    assetId,
    manifestKey: generationManifest,
    async signSegment(key) {
      signedKeys.push(key);
      return `signed:${key}`;
    },
  });

  assert.deepEqual(signedKeys, [
    `media/hls/${assetId}/job-job-1/attempt-2/segment-00000.ts`,
    `media/hls/${assetId}/job-job-1/attempt-2/segment-00001.ts`,
  ]);
});

test('video storage cleanup removes the source, manifest, and every HLS object', async () => {
  const { deleteMediaAssetStorage } =
    await import('../../src/modules/media/management-service.ts');
  const deleted = [];
  const store = {
    async listObjectKeys(input) {
      assert.equal(input.bucketClass, 'private-business');
      assert.equal(input.prefix, `media/hls/${assetId}/`);
      return [manifestKey, ...segmentKeys];
    },
    async deleteObject(input) {
      deleted.push(input);
    },
  };

  await deleteMediaAssetStorage(
    {
      id: assetId,
      kind: 'video',
      bucketClass: 'private-business',
      sourceKey,
      manifestKey,
    },
    store
  );

  assert.deepEqual(
    deleted.map((input) => input.key).sort(),
    [sourceKey, manifestKey, ...segmentKeys].sort()
  );
});

test('video storage cleanup never deletes keys owned by another asset', async () => {
  const { deleteMediaAssetStorage } =
    await import('../../src/modules/media/management-service.ts');
  const deleted = [];
  const foreignSource = 'media/source/another-asset/original.mp4';
  const foreignManifest = 'media/hls/another-asset/index.m3u8';

  await deleteMediaAssetStorage(
    {
      id: assetId,
      kind: 'video',
      bucketClass: 'private-business',
      sourceKey: foreignSource,
      manifestKey: foreignManifest,
    },
    {
      async listObjectKeys() {
        return [manifestKey, ...segmentKeys, foreignManifest];
      },
      async deleteObject(input) {
        deleted.push(input.key);
      },
    }
  );

  assert.deepEqual(deleted.sort(), [manifestKey, ...segmentKeys].sort());
  assert.equal(deleted.includes(foreignSource), false);
  assert.equal(deleted.includes(foreignManifest), false);
});

test('assignment direct-upload videos are not treated as HLS assets', async () => {
  const { reconcileReadyVideoAsset } =
    await import('../../src/modules/media/management-service.ts');
  const asset = {
    id: 'assignment-video-asset',
    kind: 'video',
    bucketClass: 'private-business',
    status: 'ready',
    sourceKey: 'assignment-media/actor-1/assignment-video-asset/original.mp4',
    manifestKey: null,
  };

  const reconciled = await reconcileReadyVideoAsset(asset, {
    async headObject() {
      throw new Error('HLS storage must not be read for assignment media');
    },
    async readObjectText() {
      throw new Error('HLS storage must not be read for assignment media');
    },
  });

  assert.equal(reconciled, asset);
});
