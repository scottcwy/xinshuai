import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const header = (...bytes) => new Uint8Array(bytes);

test('assignment non-video upload validates real MIME, format, and extension', async () => {
  const { assertAssignmentNonVideoMime } =
    await import('../../src/modules/media/assignment-upload.ts');
  const valid = (declaredMime, filename, bytes) =>
    assertAssignmentNonVideoMime({
      declaredMime,
      filename,
      header: header(...bytes),
    });

  assert.deepEqual(valid('image/jpeg', 'a.jpg', [0xff, 0xd8, 0xff]), {
    kind: 'image',
    mimeType: 'image/jpeg',
    extension: 'jpg',
  });
  assert.deepEqual(
    valid(
      'image/png',
      'a.png',
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    ),
    {
      kind: 'image',
      mimeType: 'image/png',
      extension: 'png',
    }
  );
  assert.deepEqual(
    valid('application/pdf', 'a.pdf', [0x25, 0x50, 0x44, 0x46]),
    {
      kind: 'attachment',
      mimeType: 'application/pdf',
      extension: 'pdf',
    }
  );
  assert.deepEqual(
    valid(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'a.docx',
      [0x50, 0x4b, 0x03, 0x04]
    ),
    {
      kind: 'attachment',
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
    }
  );
  assert.deepEqual(valid('text/csv', 'a.csv', [0x61, 0x2c, 0x62, 0x0a]), {
    kind: 'attachment',
    mimeType: 'text/csv',
    extension: 'csv',
  });

  const rejects = (declaredMime, filename, bytes) =>
    assert.throws(
      () =>
        assertAssignmentNonVideoMime({
          declaredMime,
          filename,
          header: header(...bytes),
        }),
      (error) => error.code === 'ASSIGNMENT_MEDIA_INVALID'
    );
  // Frozen spec §9: ZIP/RAR and other archives are forbidden.
  rejects('application/zip', 'a.zip', [0x50, 0x4b, 0x03, 0x04]);
  // Magic must match the declared image type.
  rejects('image/jpeg', 'a.jpg', [0x89, 0x50, 0x4e, 0x47]);
  rejects('application/pdf', 'a.pdf', [0x50, 0x4b, 0x03, 0x04]);
  // Office container without a matching extension.
  rejects(
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'a.zip',
    [0x50, 0x4b, 0x03, 0x04]
  );
  // Binary bytes are not txt/csv.
  rejects('text/plain', 'a.txt', [0x00, 0x01, 0x02]);
  // Video mimes are not accepted on the non-video path.
  rejects(
    'video/mp4',
    'a.mp4',
    [0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]
  );
});

test('assignment media object keys are server-shaped and bucket-classed', async () => {
  const { assignmentMediaObjectKey, assertKeyBucketClass } =
    await import('../../src/modules/media/keys.ts');
  const key = assignmentMediaObjectKey('actor-1', 'asset-2', 'mp4');
  assert.equal(key, 'assignment-media/actor-1/asset-2/original.mp4');
  assert.doesNotThrow(() => assertKeyBucketClass(key, 'private-business'));
  assert.throws(
    () => assertKeyBucketClass(key, 'public-assets'),
    (error) => error.code === 'MEDIA_KEY_INVALID'
  );
});

test('COS STS policy is least-privilege and bound to one object', async () => {
  const { cosStsPolicy } = await import('../../src/modules/media/cos-sts.ts');
  const policy = cosStsPolicy({
    bucket: 'shipany-media-1250000000',
    region: 'ap-nanjing',
    key: 'assignment-media/actor-1/asset-2/original.mp4',
  });
  assert.equal(policy.version, '2.0');
  const statement = policy.statement[0];
  assert.equal(statement.effect, 'allow');
  assert.ok(statement.action.includes('name/cos:PutObject'));
  assert.ok(statement.action.includes('name/cos:CompleteMultipartUpload'));
  assert.ok(statement.action.includes('name/cos:AbortMultipartUpload'));
  assert.equal(statement.resource.length, 1);
  assert.match(
    statement.resource[0],
    /^qcs::cos:ap-nanjing:uid\/1250000000:shipany-media-1250000000\/assignment-media\/actor-1\/asset-2\/original\.mp4$/
  );
  // The policy resource must never broaden to a wildcard prefix.
  assert.doesNotMatch(statement.resource[0], /\*|\?/);
});

test('video authorization rejects invalid inputs before touching storage', async () => {
  const { authorizeAssignmentVideoUpload } =
    await import('../../src/modules/media/assignment-upload.ts');
  const base = {
    actorId: 'user-1',
    assignmentId: 'assignment-1',
    filename: 'demo.avi',
    mimeType: 'video/avi',
    declaredSizeBytes: 100,
  };
  await assert.rejects(
    () => authorizeAssignmentVideoUpload(base),
    (error) => error.code === 'ASSIGNMENT_MEDIA_INVALID'
  );
  await assert.rejects(
    () =>
      authorizeAssignmentVideoUpload({
        ...base,
        filename: 'demo.mp4',
        mimeType: 'video/mp4',
        declaredSizeBytes: 500 * 1024 * 1024 + 1,
      }),
    (error) => error.code === 'ASSIGNMENT_MEDIA_LIMIT'
  );
  await assert.rejects(
    () =>
      authorizeAssignmentVideoUpload({
        ...base,
        filename: 'demo.mov',
        mimeType: 'video/mp4',
        declaredSizeBytes: 100,
      }),
    (error) => error.code === 'ASSIGNMENT_MEDIA_INVALID'
  );
});

test('COS upload authorization fails closed when COS env is not configured', async () => {
  const { issueCosUploadCredentials } =
    await import('../../src/modules/media/cos-sts.ts');
  // The test environment never sets COS_*; the service must fail with a
  // stable code instead of leaking empty credentials.
  await assert.rejects(
    () =>
      issueCosUploadCredentials({
        bucket: 'shipany-media-1250000000',
        region: 'ap-nanjing',
        key: 'assignment-media/u/a/original.mp4',
      }),
    (error) => error.code === 'COS_STS_UNAVAILABLE'
  );
});

test('assignment media error codes are registered with correct statuses', async () => {
  const resp = await read('src/lib/resp.ts');
  for (const entry of [
    'ASSIGNMENT_UPLOAD_SESSION_INVALID: 400',
    'ASSIGNMENT_UPLOAD_SESSION_EXPIRED: 409',
    'ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH: 409',
    'ASSIGNMENT_UPLOAD_SESSION_CREATE_FAILED: 500',
  ]) {
    assert.match(resp, new RegExp(entry), entry);
  }
});

test('upload quota is assignment scoped, size aware, and serialized', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const quotaStart = service.indexOf('async function countScopeUnboundAssets');
  const quotaEnd = service.indexOf('async function writeAssignmentMediaAudit');
  const quota = service.slice(quotaStart, quotaEnd);

  assert.match(quota, /mediaUploadSession\.scopeType/);
  assert.match(quota, /mediaUploadSession\.scopeId/);
  assert.match(quota, /input\.assignmentId/);
  assert.match(quota, /SUM\(/i);
  assert.match(quota, /ASSIGNMENT_NON_VIDEO_TOTAL_BYTES/);
  assert.match(quota, /for\('update'\)/);
});

test('pending cleanup includes legacy private attachments', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const cleanup = service.slice(
    service.indexOf('export async function cleanupAssignmentMedia')
  );
  assert.match(cleanup, /startsWith\('attachments\/'\)/);
});
