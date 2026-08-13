import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

function createMediaTxStub({ asset, updated }) {
  const calls = { select: 0, update: 0, insert: 0 };
  let assetSelects = 0;
  const chain = (result) => {
    const query = {
      from() {
        return query;
      },
      where() {
        return query;
      },
      limit() {
        return query;
      },
      orderBy() {
        return query;
      },
      for() {
        return query;
      },
      set() {
        return query;
      },
      values() {
        return query;
      },
      returning() {
        return query;
      },
      then(resolve, reject) {
        return Promise.resolve(result()).then(resolve, reject);
      },
    };
    return query;
  };
  return {
    calls,
    select() {
      calls.select += 1;
      assetSelects += 1;
      return chain(() => (assetSelects === 1 ? [asset] : []));
    },
    update() {
      calls.update += 1;
      return chain(() => (updated ? [updated] : []));
    },
    insert() {
      calls.insert += 1;
      return chain(() => []);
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

test('HLS object verification bounds concurrent segment HEAD requests', async () => {
  const segmentNames = Array.from(
    { length: 25 },
    (_, index) => `segment-${String(index).padStart(5, '0')}.ts`
  );
  const largeManifest = ['#EXTM3U', ...segmentNames].join('\n');
  let active = 0;
  let maximum = 0;

  await assertHlsObjectSet({
    assetId,
    sourceKey,
    manifestKey,
    manifest: largeManifest,
    objectStore: {
      async headObject(input) {
        if (!input.key.endsWith('.ts')) return true;
        active += 1;
        maximum = Math.max(maximum, active);
        await new Promise((resolve) => setImmediate(resolve));
        active -= 1;
        return true;
      },
    },
  });

  assert.ok(maximum > 1);
  assert.ok(maximum <= 8, `segment HEAD concurrency was ${maximum}`);
});

test('asset reconciliation uses the documented bounded concurrency', async () => {
  const { MEDIA_ASSET_VERIFY_CONCURRENCY, reconcileReadyVideoAssets } =
    await import('../../src/modules/media/management-service.ts');
  assert.equal(typeof reconcileReadyVideoAssets, 'function');
  assert.equal(MEDIA_ASSET_VERIFY_CONCURRENCY, 8);
  let active = 0;
  let maximum = 0;
  const assets = Array.from({ length: 7 }, (_, index) => ({ id: index }));

  const reconciled = await reconcileReadyVideoAssets(
    assets,
    async (item, unexpectedArgument) => {
      assert.equal(unexpectedArgument, undefined);
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setImmediate(resolve));
      active -= 1;
      return item;
    }
  );

  assert.deepEqual(reconciled, assets);
  assert.ok(maximum > 1);
  assert.ok(
    maximum <= MEDIA_ASSET_VERIFY_CONCURRENCY,
    `asset reconciliation concurrency was ${maximum}`
  );
});

test('ready pagination refills a page after stale assets are downgraded', async () => {
  const { loadVerifiedMediaAssetPage } =
    await import('../../src/modules/media/management-service.ts');
  assert.equal(typeof loadVerifiedMediaAssetPage, 'function');
  const assets = [
    { id: 'A', status: 'ready', stale: true },
    { id: 'B', status: 'ready' },
    { id: 'C', status: 'ready' },
    { id: 'D', status: 'ready' },
  ];
  const loadPage = (page) => async () => {
    const ready = assets.filter((asset) => asset.status === 'ready');
    return {
      rows: ready.slice((page - 1) * 2, page * 2),
      total: ready.length,
    };
  };
  const reconcile = async (asset) => {
    if (!asset.stale) return asset;
    asset.status = 'failed';
    return asset;
  };

  const first = await loadVerifiedMediaAssetPage({
    readyOnly: true,
    loadPage: loadPage(1),
    reconcile,
  });
  const second = await loadVerifiedMediaAssetPage({
    readyOnly: true,
    loadPage: loadPage(2),
    reconcile,
  });

  assert.deepEqual(
    first.rows.map((asset) => asset.id),
    ['B', 'C']
  );
  assert.deepEqual(
    second.rows.map((asset) => asset.id),
    ['D']
  );
  assert.equal(first.total, 3);
  assert.equal(second.total, 3);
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

test('dev random attempt generations remain readable and rewritable', async () => {
  const { readVerifiedHlsManifest, rewriteHlsManifest } =
    await import('../../src/modules/media/manifest.ts');
  const randomGeneration = 'attempt-2-6d9f75c8';
  const randomManifestKey = mediaManifestObjectKey(assetId, randomGeneration);
  const randomSegmentKeys = segmentKeys.map((_, index) =>
    mediaSegmentObjectKey(
      assetId,
      `segment-${String(index).padStart(5, '0')}.ts`,
      randomGeneration
    )
  );
  const existing = new Set([
    sourceKey,
    randomManifestKey,
    ...randomSegmentKeys,
  ]);

  const verified = await readVerifiedHlsManifest({
    assetId,
    sourceKey,
    manifestKey: randomManifestKey,
    objectStore: {
      async readObjectText(input) {
        assert.equal(input.key, randomManifestKey);
        return manifest;
      },
      async headObject(input) {
        return existing.has(input.key);
      },
    },
  });
  const signedKeys = [];
  await rewriteHlsManifest({
    assetId,
    manifestKey: randomManifestKey,
    manifest: verified,
    async signSegment(key) {
      signedKeys.push(key);
      return `signed:${key}`;
    },
  });

  assert.deepEqual(signedKeys, randomSegmentKeys);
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

test('storage cleanup requires the asset id in the namespace asset segment', async () => {
  const { deleteMediaAssetStorage } =
    await import('../../src/modules/media/management-service.ts');
  const deleted = [];
  const actualAssetId = 'actual-asset';
  const misleadingOwnerId = 'misleading-owner';

  const misleadingKeys = [
    `assignment-media/${misleadingOwnerId}/${actualAssetId}/original.mp4`,
    `attachments/${misleadingOwnerId}/${actualAssetId}/original.pdf`,
    `site/${misleadingOwnerId}/${actualAssetId}/image.png`,
  ];
  for (const misleadingKey of misleadingKeys) {
    await deleteMediaAssetStorage(
      {
        id: misleadingOwnerId,
        kind: 'attachment',
        bucketClass: misleadingKey.startsWith('site/')
          ? 'public-assets'
          : 'private-business',
        sourceKey: misleadingKey,
        manifestKey: null,
      },
      {
        async listObjectKeys() {
          return [];
        },
        async deleteObject(input) {
          deleted.push(input.key);
        },
      }
    );
  }

  assert.deepEqual(deleted, []);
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

test('playable HLS references reject assignment uploads and mismatched manifests', async () => {
  const { isManagedHlsAssetKeySet } =
    await import('../../src/modules/media/keys.ts');
  assert.equal(typeof isManagedHlsAssetKeySet, 'function');

  assert.equal(
    isManagedHlsAssetKeySet({
      assetId,
      sourceKey,
      manifestKey,
    }),
    true
  );
  assert.equal(
    isManagedHlsAssetKeySet({
      assetId,
      sourceKey: `assignment-media/user-1/${assetId}/original.mp4`,
      manifestKey: null,
    }),
    false
  );
  assert.equal(
    isManagedHlsAssetKeySet({
      assetId,
      sourceKey,
      manifestKey: 'media/hls/another-asset/index.m3u8',
    }),
    false
  );
});

test('portfolio video validation accepts managed HLS and rejects assignment uploads', async () => {
  const { assertPrivateVideoAsset } =
    await import('../../src/modules/public-content/media.ts');
  const transactionReturning = (asset) => ({
    select(projection) {
      const selected = Object.fromEntries(
        Object.keys(projection).map((key) => [key, asset[key]])
      );
      return {
        from() {
          return {
            where() {
              return {
                async limit() {
                  return [selected];
                },
              };
            },
          };
        },
      };
    },
  });

  await assert.doesNotReject(
    assertPrivateVideoAsset(
      transactionReturning({ id: assetId, sourceKey, manifestKey }),
      assetId
    )
  );
  await assert.rejects(
    assertPrivateVideoAsset(
      transactionReturning({
        id: assetId,
        sourceKey: `assignment-media/user-1/${assetId}/original.mp4`,
        manifestKey: null,
      }),
      assetId
    ),
    (error) => error?.code === 'PUBLIC_ASSET_INVALID'
  );
});

test('media documentation describes traceable HLS generations only', async () => {
  const documentation = await readFile(
    new URL('../../docs/backend/MEDIA.md', import.meta.url),
    'utf8'
  );
  assert.match(
    documentation,
    /media\/hls\/\{assetId\}\/job-\{jobId\}\/attempt-\{attempt\}\/index\.m3u8/
  );
  assert.doesNotMatch(documentation, /FFmpeg 输出使用资产 ID 的确定性路径/);
});

test('HLS confirmation propagates transient storage unavailability', async () => {
  const { assertHlsObjectSet } =
    await import('../../src/modules/media/manifest.ts');
  const store = {
    async headObject() {
      const error = new Error('R2 对象确认失败：HTTP 503');
      error.code = 'MEDIA_STORAGE_UNAVAILABLE';
      throw error;
    },
  };

  await assert.rejects(
    assertHlsObjectSet({
      assetId,
      sourceKey,
      manifestKey,
      manifest,
      objectStore: store,
    }),
    (error) => error?.code === 'MEDIA_STORAGE_UNAVAILABLE'
  );
});

test('HLS confirmation propagates permission/signature failures', async () => {
  const { assertHlsObjectSet } =
    await import('../../src/modules/media/manifest.ts');
  const store = {
    async headObject() {
      const error = new Error('COS 对象访问被拒绝');
      error.code = 'COS_UPLOAD_FORBIDDEN';
      throw error;
    },
  };

  await assert.rejects(
    assertHlsObjectSet({
      assetId,
      sourceKey,
      manifestKey,
      manifest,
      objectStore: store,
    }),
    (error) => error?.code === 'COS_UPLOAD_FORBIDDEN'
  );
});

test('HLS confirmation forwards cancellation to every headObject call', async () => {
  const { assertHlsObjectSet } =
    await import('../../src/modules/media/manifest.ts');
  const controller = new AbortController();
  controller.abort(new Error('cancelled'));
  const seenSignals = [];
  const store = {
    async headObject(input) {
      seenSignals.push(input.signal);
      throw input.signal?.reason ?? new Error('aborted');
    },
  };

  await assert.rejects(
    assertHlsObjectSet({
      assetId,
      sourceKey,
      manifestKey,
      manifest,
      objectStore: store,
      signal: controller.signal,
    }),
    (error) => error?.message === 'cancelled'
  );
  assert.ok(seenSignals.length > 0, 'headObject must receive the abort signal');
  assert.ok(
    seenSignals.every((signal) => signal === controller.signal),
    'the caller signal must be forwarded unchanged'
  );
});

test('verified manifest read maps missing objects without hiding other failures', async () => {
  const { readVerifiedHlsManifest } =
    await import('../../src/modules/media/manifest.ts');
  const missing = new Error('R2 读取失败：HTTP 404');
  missing.code = 'MEDIA_OBJECT_NOT_FOUND';

  await assert.rejects(
    readVerifiedHlsManifest({
      assetId,
      sourceKey,
      manifestKey,
      objectStore: {
        async readObjectText() {
          throw missing;
        },
        async headObject() {
          return true;
        },
      },
    }),
    (error) => error?.code === 'MEDIA_HLS_OBJECT_MISSING'
  );

  const unavailable = new Error('R2 读取失败：系统错误 ECONNRESET');
  unavailable.code = 'MEDIA_STORAGE_UNAVAILABLE';
  await assert.rejects(
    readVerifiedHlsManifest({
      assetId,
      sourceKey,
      manifestKey,
      objectStore: {
        async readObjectText() {
          throw unavailable;
        },
        async headObject() {
          return true;
        },
      },
    }),
    (error) => error?.code === 'MEDIA_STORAGE_UNAVAILABLE'
  );

  const forbidden = new Error('COS 对象访问被拒绝');
  forbidden.code = 'COS_UPLOAD_FORBIDDEN';
  await assert.rejects(
    readVerifiedHlsManifest({
      assetId,
      sourceKey,
      manifestKey,
      objectStore: {
        async readObjectText() {
          throw forbidden;
        },
        async headObject() {
          return true;
        },
      },
    }),
    (error) => error?.code === 'COS_UPLOAD_FORBIDDEN'
  );
});

test('light HLS verification only HEADs the source and manifest objects', async () => {
  const { assertHlsObjectSet } =
    await import('../../src/modules/media/manifest.ts');
  const seen = [];
  const segmentNames = await assertHlsObjectSet({
    assetId,
    sourceKey,
    manifestKey,
    manifest,
    verifySegments: false,
    objectStore: {
      async headObject(input) {
        seen.push(input.key);
        return true;
      },
    },
  });

  assert.deepEqual(segmentNames, ['segment-00000.ts', 'segment-00001.ts']);
  assert.deepEqual(seen.sort(), [sourceKey, manifestKey].sort());
  assert.equal(
    seen.some((key) => key.endsWith('.ts')),
    false,
    'light verification must not HEAD any HLS segment'
  );
});

test('light verified manifest read still returns the manifest text', async () => {
  const { readVerifiedHlsManifest } =
    await import('../../src/modules/media/manifest.ts');
  const seen = [];
  const verified = await readVerifiedHlsManifest({
    assetId,
    sourceKey,
    manifestKey,
    verifySegments: false,
    objectStore: {
      async readObjectText(input) {
        assert.equal(input.key, manifestKey);
        return manifest;
      },
      async headObject(input) {
        seen.push(input.key);
        return true;
      },
    },
  });

  assert.equal(verified, manifest);
  assert.deepEqual(seen.sort(), [sourceKey, manifestKey].sort());
});

test('light list reconciliation tolerates transient storage errors without downgrading', async () => {
  const { reconcileReadyVideoAssetForList } =
    await import('../../src/modules/media/management-service.ts');
  const asset = {
    id: assetId,
    kind: 'video',
    status: 'ready',
    bucketClass: 'private-business',
    sourceKey,
    manifestKey,
  };

  for (const code of ['MEDIA_STORAGE_UNAVAILABLE', 'COS_UPLOAD_FORBIDDEN']) {
    const error = new Error(`storage error: ${code}`);
    error.code = code;
    const tx = {
      select() {
        throw new Error('degradation transaction must not run');
      },
      update() {
        throw new Error('degradation transaction must not run');
      },
      insert() {
        throw new Error('degradation transaction must not run');
      },
    };
    const reconciled = await reconcileReadyVideoAssetForList(
      asset,
      {
        async readObjectText() {
          throw error;
        },
        async headObject() {
          return true;
        },
      },
      tx
    );

    assert.equal(reconciled, asset, `${code} must keep the asset`);
    assert.equal(reconciled.status, 'ready');
  }
});

test('light list reconciliation downgrades deterministically missing objects', async () => {
  const { reconcileReadyVideoAssetForList } =
    await import('../../src/modules/media/management-service.ts');
  const asset = {
    id: assetId,
    kind: 'video',
    status: 'ready',
    bucketClass: 'private-business',
    sourceKey,
    manifestKey,
  };
  const missing = new Error('R2 读取失败：HTTP 404');
  missing.code = 'MEDIA_OBJECT_NOT_FOUND';
  const updated = {
    ...asset,
    status: 'failed',
    manifestKey: null,
    errorCode: 'MEDIA_HLS_OBJECT_MISSING',
  };
  const tx = createMediaTxStub({ asset, updated });

  const reconciled = await reconcileReadyVideoAssetForList(
    asset,
    {
      async readObjectText() {
        throw missing;
      },
      async headObject() {
        return true;
      },
    },
    tx
  );

  assert.equal(reconciled.status, 'failed');
  assert.equal(reconciled.errorCode, 'MEDIA_HLS_OBJECT_MISSING');
  assert.equal(
    tx.calls.update,
    1,
    'downgrade transaction must lock and update'
  );
  assert.equal(tx.calls.insert, 1, 'failed mediaJob must be written');
});

test('light list reconciliation refills a page only after deterministic downgrades', async () => {
  const { loadVerifiedMediaAssetPage, reconcileReadyVideoAssetForList } =
    await import('../../src/modules/media/management-service.ts');
  const stale = {
    id: assetId,
    kind: 'video',
    status: 'ready',
    bucketClass: 'private-business',
    sourceKey,
    manifestKey,
  };
  const okSourceKey = mediaSourceObjectKey('light-ok-asset', 'mp4');
  const okManifestKey = mediaManifestObjectKey('light-ok-asset');
  const ok = {
    id: 'light-ok-asset',
    kind: 'video',
    status: 'ready',
    bucketClass: 'private-business',
    sourceKey: okSourceKey,
    manifestKey: okManifestKey,
  };
  const missing = new Error('R2 读取失败：HTTP 404');
  missing.code = 'MEDIA_OBJECT_NOT_FOUND';
  const goodStore = {
    async readObjectText() {
      return manifest;
    },
    async headObject() {
      return true;
    },
  };
  const failingStore = {
    async readObjectText() {
      throw missing;
    },
    async headObject() {
      return true;
    },
  };
  const updatedStale = {
    ...stale,
    status: 'failed',
    manifestKey: null,
    errorCode: 'MEDIA_HLS_OBJECT_MISSING',
  };
  const tx = createMediaTxStub({ asset: stale, updated: updatedStale });

  let loadPageCalls = 0;
  const result = await loadVerifiedMediaAssetPage({
    readyOnly: true,
    loadPage: async () => {
      loadPageCalls += 1;
      if (loadPageCalls === 1) return { rows: [stale, ok], total: 2 };
      return { rows: [ok], total: 1 };
    },
    reconcile: (asset) =>
      reconcileReadyVideoAssetForList(
        asset,
        asset.id === stale.id ? failingStore : goodStore,
        tx
      ),
  });

  assert.equal(
    loadPageCalls,
    2,
    'deterministic downgrade must refill the page'
  );
  assert.deepEqual(
    result.rows.map((asset) => asset.id),
    [ok.id]
  );
  assert.equal(tx.calls.update, 1, 'downgrade transaction must run');
  assert.equal(tx.calls.insert, 1, 'failed mediaJob must be written');
});

test('light list reconciliation tolerates transient errors without refill or DB writes', async () => {
  const { loadVerifiedMediaAssetPage, reconcileReadyVideoAssetForList } =
    await import('../../src/modules/media/management-service.ts');
  const asset = {
    id: assetId,
    kind: 'video',
    status: 'ready',
    bucketClass: 'private-business',
    sourceKey,
    manifestKey,
  };
  const unavailable = new Error('R2 对象确认失败：HTTP 503');
  unavailable.code = 'MEDIA_STORAGE_UNAVAILABLE';
  const tx = {
    select() {
      throw new Error('degradation transaction must not run');
    },
    update() {
      throw new Error('degradation transaction must not run');
    },
    insert() {
      throw new Error('degradation transaction must not run');
    },
  };

  let loadPageCalls = 0;
  const result = await loadVerifiedMediaAssetPage({
    readyOnly: true,
    loadPage: async () => {
      loadPageCalls += 1;
      return { rows: [asset], total: 1 };
    },
    reconcile: (item) =>
      reconcileReadyVideoAssetForList(
        item,
        {
          async readObjectText() {
            throw unavailable;
          },
          async headObject() {
            return true;
          },
        },
        tx
      ),
  });

  assert.equal(loadPageCalls, 1, 'transient errors must not refill the page');
  assert.deepEqual(
    result.rows.map((item) => item.id),
    [asset.id]
  );
  assert.equal(result.rows[0].status, 'ready');
});
