import assert from 'node:assert/strict';
import test from 'node:test';

test('MinIO video authorization creates a short-lived S3 presigned PUT URL', async () => {
  const { createMinioUploadAuthorization } =
    await import('../../src/modules/media/minio-upload.ts');

  const issued = await createMinioUploadAuthorization({
    config: {
      bucket: 'codex-assignment-media-1250000000',
      endpoint: 'http://127.0.0.1:19000',
      accessKey: 'minio-test-access',
      secretKey: 'minio-test-secret',
      region: 'us-east-1',
    },
    key: 'assignment-media/actor-1/asset-1/original.mp4',
    contentType: 'video/mp4',
    expiresInSeconds: 600,
  });

  const url = new URL(issued.uploadUrl);
  assert.equal(url.protocol, 'http:');
  assert.equal(
    url.pathname,
    '/codex-assignment-media-1250000000/assignment-media/actor-1/asset-1/original.mp4'
  );
  assert.equal(url.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '600');
  assert.match(url.searchParams.get('X-Amz-SignedHeaders') || '', /host/);
  assert.equal(issued.contentType, 'video/mp4');
});
