import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

test('media R2/S3 adapter uses aws4fetch, regions, and streams temporary files', async () => {
  const source = await readFile(
    new URL('../../src/modules/media/r2.ts', import.meta.url),
    'utf8'
  );
  assert.match(source, /aws4fetch/);
  assert.match(source, /createReadStream/);
  assert.match(source, /X-Amz-Content-Sha256/);
  assert.match(source, /r2_public_region/);
  assert.match(source, /r2_private_region/);
  assert.match(source, /region: config\.region \|\| 'auto'/);
  assert.match(source, /deleteR2Object/);
  assert.doesNotMatch(source, /@aws-sdk\/client-s3/);
  void root;
});

test('media upload attempts deterministic R2 cleanup when PUT fails', async () => {
  const { putObjectWithCompensation } =
    await import('../../src/modules/media/upload-service.ts');
  const deleted = [];
  const objectStore = {
    async putObject() {
      throw new Error('simulated R2 PUT failure');
    },
    async deleteObject(input) {
      deleted.push(input);
    },
  };
  const input = {
    bucketClass: 'public-assets',
    key: 'home/asset-1/original.png',
    filePath: '/tmp/asset-1',
    contentType: 'image/png',
  };

  await assert.rejects(
    putObjectWithCompensation(objectStore, input),
    /simulated R2 PUT failure/
  );
  assert.deepEqual(deleted, [
    { bucketClass: input.bucketClass, key: input.key },
  ]);
});
