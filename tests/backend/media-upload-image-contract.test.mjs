import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('admin media-assets POST image route contract', async () => {
  const content = await read('src/routes/api/admin/media-assets/index.ts');
  assert.match(content, /POST/);
  assert.match(content, /media\.write/);
  assert.match(content, /requireSafeMutationOrigin/);
  assert.match(content, /Idempotency-Key/);
  assert.match(content, /parseAdminMediaUpload/);
  assert.match(content, /kind/);
  assert.match(content, /title/);
});

test('image upload rejects missing Idempotency-Key', async () => {
  const route = await read('src/routes/api/admin/media-assets/index.ts');
  assert.match(route, /Idempotency-Key/);
  assert.match(route, /IDEMPOTENCY_CONFLICT/);
});

test('image upload requires media.write permission', async () => {
  const route = await read('src/routes/api/admin/media-assets/index.ts');
  assert.match(route, /media\.write/);
});

test('admin media upload accepts only image or video kinds', async () => {
  const route = await read('src/routes/api/admin/media-assets/index.ts');
  assert.match(route, /kind !== 'image' && kind !== 'video'/);
});

test('image upload only accepts JPEG/PNG/GIF/WebP MIME types', async () => {
  const validation = await import('../../src/modules/media/validation.ts');
  assert.deepEqual(
    [...validation.ALLOWED_IMAGE_MIMES],
    ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
  );
});

test('image upload enforces 10 MB size limit', async () => {
  const validation = await import('../../src/modules/media/validation.ts');
  assert.equal(validation.MEDIA_UPLOAD_LIMITS.image, 10 * 1024 * 1024);
});

test('image upload requires ClamAV scan and fails closed when unavailable', async () => {
  const validation = await import('../../src/modules/media/validation.ts');
  assert.throws(
    () => validation.assertClamAvClean({ status: 'unavailable' }),
    (error) => error.code === 'MEDIA_SCAN_UNAVAILABLE'
  );
});

test('image upload writes to public-assets bucket', async () => {
  const { bucketClassForUploadKind } =
    await import('../../src/modules/media/upload-service.ts');
  assert.equal(bucketClassForUploadKind('image'), 'public-assets');
  assert.equal(bucketClassForUploadKind('video'), 'private-business');
});

test('image upload returns 201 with asset data and null job', async () => {
  const service = await read('src/modules/media/upload-service.ts');
  assert.match(service, /input\.kind === 'video' \? 202 : 201/);
  assert.match(service, /serializeMediaJob\(job\)/);
});

test('image upload response serializer does not expose internal storage fields', async () => {
  const service = await read('src/modules/media/upload-service.ts');
  const serializer = service.slice(
    service.indexOf('export function serializeMediaAsset'),
    service.indexOf('export function serializeMediaJob')
  );
  assert.doesNotMatch(serializer, /sourceKey|bucketClass|leaseOwner/);
});

test('image upload supports Idempotency-Key replay returning same response', async () => {
  const uploadRequests = await read('src/modules/media/upload-requests.ts');
  assert.match(uploadRequests, /claimMediaUploadRequest/);
  assert.match(uploadRequests, /state: 'replay'/);
  assert.match(uploadRequests, /status === 'succeeded'/);
});

test('image client does not report a failed asset as a successful upload', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        message: 'ok',
        data: {
          asset: {
            kind: 'image',
            status: 'failed',
            publicUrl: 'https://cdn.example.invalid/image.png',
            errorMessage: 'MIME mismatch',
          },
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  try {
    const { uploadAdminImage } =
      await import('../../src/lib/media-upload-client.ts');
    await assert.rejects(
      () =>
        uploadAdminImage(
          new File([Buffer.from('not an image')], 'broken.png', {
            type: 'image/png',
          })
        ),
      /MIME mismatch|上传未完成/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('image client rejects a ready asset with a mismatched MIME or missing ID', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        message: 'ok',
        data: {
          asset: {
            id: '',
            kind: 'image',
            status: 'ready',
            mimeType: 'image/jpeg',
            publicUrl: 'https://cdn.example.invalid/image.png',
          },
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  try {
    const { uploadAdminImage } =
      await import('../../src/lib/media-upload-client.ts');
    await assert.rejects(
      () =>
        uploadAdminImage(
          new File([Buffer.from('not an image')], 'broken.png', {
            type: 'image/png',
          })
        ),
      /上传未完成/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
