import assert from 'node:assert/strict';
import test from 'node:test';

import {
  listObjectsV2,
  paginateAllKeys,
} from '../../src/modules/media/r2-list.ts';

function xml({ truncated = false, token = null, objects = [] } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <IsTruncated>${truncated}</IsTruncated>
  ${token ? `<NextContinuationToken>${token}</NextContinuationToken>` : ''}
  ${objects
    .map(
      ({ key, size }) =>
        `<Contents><Key>${key}</Key>${size === undefined ? '' : `<Size>${size}</Size>`}</Contents>`
    )
    .join('')}
</ListBucketResult>`;
}

test('listObjectsV2 builds a read-only ListObjectsV2 request and parses XML', async () => {
  let request;
  const result = await listObjectsV2({
    endpoint: 'https://account.r2.cloudflarestorage.com',
    bucket: 'media-bucket',
    prefix: 'media/',
    fetch: async (candidate) => {
      request = candidate;
      return new Response(
        xml({
          objects: [
            { key: 'media/source/a.mp4', size: 10 },
            { key: 'media/hls/a/index.m3u8', size: 20 },
          ],
        }),
        { status: 200 }
      );
    },
  });

  assert.equal(request.method, 'GET');
  const url = new URL(request.url);
  assert.equal(url.searchParams.get('list-type'), '2');
  assert.equal(url.searchParams.get('prefix'), 'media/');
  assert.equal(url.searchParams.get('max-keys'), '1000');
  assert.deepEqual(result.contents, [
    { key: 'media/source/a.mp4', size: 10 },
    { key: 'media/hls/a/index.m3u8', size: 20 },
  ]);
  assert.equal(result.totalBytes, 30);
});

test('listObjectsV2 uses virtual-hosted bucket URLs for Tencent COS', async () => {
  let request;
  await listObjectsV2({
    endpoint: 'https://cos.ap-nanjing.myqcloud.com',
    bucket: 'sseeaai-private-1455157008',
    prefix: 'media/',
    fetch: async (candidate) => {
      request = candidate;
      return new Response(xml(), { status: 200 });
    },
  });

  const url = new URL(request.url);
  assert.equal(
    url.hostname,
    'sseeaai-private-1455157008.cos.ap-nanjing.myqcloud.com'
  );
  assert.equal(url.pathname, '/');
});

test('listObjectsV2 sends continuation tokens and accepts custom page size', async () => {
  let request;
  await listObjectsV2({
    endpoint: 'https://account.r2.cloudflarestorage.com',
    bucket: 'media-bucket',
    continuationToken: 'page-2',
    maxKeys: 500,
    fetch: async (candidate) => {
      request = candidate;
      return new Response(xml(), { status: 200 });
    },
  });
  const url = new URL(request.url);
  assert.equal(url.searchParams.get('continuation-token'), 'page-2');
  assert.equal(url.searchParams.get('max-keys'), '500');
});

test('paginateAllKeys follows every page and sums object sizes', async () => {
  const tokens = [];
  const result = await paginateAllKeys({
    endpoint: 'https://account.r2.cloudflarestorage.com',
    bucket: 'media-bucket',
    prefix: 'media/',
    fetch: async (request) => {
      const token = new URL(request.url).searchParams.get('continuation-token');
      tokens.push(token);
      return new Response(
        token
          ? xml({ objects: [{ key: 'media/b', size: 7 }] })
          : xml({
              truncated: true,
              token: 'next',
              objects: [{ key: 'media/a', size: 5 }],
            }),
        { status: 200 }
      );
    },
  });
  assert.deepEqual(tokens, [null, 'next']);
  assert.equal(result.totalBytes, 12);
  assert.deepEqual(
    result.objects.map((object) => object.key),
    ['media/a', 'media/b']
  );
});

test('r2 list failures fail closed with MEDIA_STORAGE_UNAVAILABLE', async () => {
  await assert.rejects(
    listObjectsV2({
      endpoint: 'https://account.r2.cloudflarestorage.com',
      bucket: 'media-bucket',
      fetch: async () => new Response('denied', { status: 403 }),
    }),
    (error) => error.code === 'MEDIA_STORAGE_UNAVAILABLE'
  );
  await assert.rejects(
    listObjectsV2({
      endpoint: 'https://account.r2.cloudflarestorage.com',
      bucket: 'media-bucket',
      fetch: async () => new Response('<broken', { status: 200 }),
    }),
    (error) => error.code === 'MEDIA_STORAGE_UNAVAILABLE'
  );
});
