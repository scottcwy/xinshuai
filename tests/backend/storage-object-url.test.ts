import assert from 'node:assert/strict';
import test from 'node:test';

import { buildS3ObjectUrl } from '../../src/core/storage/object-url';
import { R2Provider } from '../../src/core/storage/r2';

test('builds virtual-hosted URLs for Tencent COS endpoints', () => {
  const url = buildS3ObjectUrl({
    endpoint: 'https://cos.ap-nanjing.myqcloud.com',
    bucket: 'sseeaai-private-1455157008',
    key: 'media/asset one.txt',
  });

  assert.equal(
    url,
    'https://sseeaai-private-1455157008.cos.ap-nanjing.myqcloud.com/media/asset%20one.txt'
  );
});

test('keeps path-style URLs for Cloudflare R2 endpoints', () => {
  const url = buildS3ObjectUrl({
    endpoint: 'https://account.r2.cloudflarestorage.com',
    bucket: 'media',
    key: 'media/asset one.txt',
  });

  assert.equal(
    url,
    'https://account.r2.cloudflarestorage.com/media/media/asset%20one.txt'
  );
});

test('R2Provider uses the COS URL style for its fallback public URL', () => {
  const provider = new R2Provider({
    accountId: '',
    accessKeyId: 'access-key',
    secretAccessKey: 'secret-key',
    bucket: 'sseeaai-public-1455157008',
    region: 'ap-nanjing',
    endpoint: 'https://cos.ap-nanjing.myqcloud.com',
  });

  assert.equal(
    provider.getPublicUrl?.({ key: 'media/asset one.txt' }),
    'https://sseeaai-public-1455157008.cos.ap-nanjing.myqcloud.com/uploads/media/asset%20one.txt'
  );
});
