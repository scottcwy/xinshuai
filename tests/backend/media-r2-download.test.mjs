import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

let server;
let port;
let responseMode = 'header-mismatch';

before(async () => {
  server = createServer((_request, response) => {
    if (responseMode === 'header-mismatch') {
      response.writeHead(200, { 'content-length': '4' });
      response.end('data');
      return;
    }
    response.writeHead(200);
    response.end('data');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
});

test('R2 download rejects a source whose response size differs from HEAD', async () => {
  const { envConfigs } = await import('../../src/config/index.ts');
  const { downloadR2Object } = await import('../../src/modules/media/r2.ts');
  const original = {
    bucket: envConfigs.r2_private_bucket,
    endpoint: envConfigs.r2_private_endpoint,
    accessKey: envConfigs.r2_private_access_key,
    secretKey: envConfigs.r2_private_secret_key,
  };
  const tempDir = await mkdtemp(join(tmpdir(), 'r2-download-test-'));

  Object.assign(envConfigs, {
    r2_private_bucket: 'worker-test-bucket',
    r2_private_endpoint: `http://127.0.0.1:${port}`,
    r2_private_access_key: 'worker-test-access',
    r2_private_secret_key: 'worker-test-secret',
  });

  try {
    responseMode = 'header-mismatch';
    await assert.rejects(
      downloadR2Object({
        bucketClass: 'private-business',
        key: 'media/source/asset/original.mp4',
        filePath: join(tempDir, 'header-mismatch.bin'),
        expectedSizeBytes: 3,
      }),
      (error) => error?.code === 'MEDIA_SOURCE_SIZE_MISMATCH'
    );

    responseMode = 'no-header-exact';
    const noHeaderPath = join(tempDir, 'no-header-exact.bin');
    await downloadR2Object({
      bucketClass: 'private-business',
      key: 'media/source/asset/original.mp4',
      filePath: noHeaderPath,
      expectedSizeBytes: 4,
    });
    assert.equal(await readFile(noHeaderPath, 'utf8'), 'data');

    responseMode = 'stream-overflow';
    await assert.rejects(
      downloadR2Object({
        bucketClass: 'private-business',
        key: 'media/source/asset/original.mp4',
        filePath: join(tempDir, 'stream-overflow.bin'),
        expectedSizeBytes: 3,
      }),
      (error) => error?.code === 'MEDIA_SOURCE_SIZE_MISMATCH'
    );
  } finally {
    Object.assign(envConfigs, {
      r2_private_bucket: original.bucket,
      r2_private_endpoint: original.endpoint,
      r2_private_access_key: original.accessKey,
      r2_private_secret_key: original.secretKey,
    });
    await rm(tempDir, { recursive: true, force: true });
  }
});
