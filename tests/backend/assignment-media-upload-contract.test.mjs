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
  rejects('image/jpeg', 'a.png', [0xff, 0xd8, 0xff]);
  rejects(
    'image/png',
    'a.jpg',
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  );
  rejects('application/pdf', 'a.pdf', [0x50, 0x4b, 0x03, 0x04]);
  rejects('application/pdf', 'a.txt', [0x25, 0x50, 0x44, 0x46]);
  // Office container without a matching extension.
  rejects(
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'a.zip',
    [0x50, 0x4b, 0x03, 0x04]
  );
  // Binary bytes are not txt/csv.
  rejects('text/plain', 'a.txt', [0x00, 0x01, 0x02]);
  rejects('text/plain', 'a.csv', [0x61, 0x2c, 0x62]);
  rejects('text/csv', 'a.txt', [0x61, 0x2c, 0x62]);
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

test('COS STS uses Tencent TC3 calendar date in credential scope', async () => {
  const environment = {
    COS_BUCKET: 'shipany-media-1250000000',
    COS_REGION: 'ap-nanjing',
    COS_SECRET_ID: 'secret-id-only-for-test',
    COS_SECRET_KEY: 'secret-key-only-for-test',
    COS_STS_ENDPOINT: 'sts.tencentcloudapi.com',
    R2_PRIVATE_BUCKET: 'shipany-media-1250000000',
    R2_PRIVATE_ENDPOINT: 'https://cos.ap-nanjing.myqcloud.com',
    R2_PRIVATE_REGION: 'ap-nanjing',
    R2_PRIVATE_ACCESS_KEY: 'private-access-key-only-for-test',
    R2_PRIVATE_SECRET_KEY: 'private-secret-key-only-for-test',
  };
  const previousEnvironment = new Map(
    Object.keys(environment).map((key) => [key, process.env[key]])
  );
  const originalFetch = globalThis.fetch;
  let capturedRequest;

  Object.assign(process.env, environment);
  globalThis.fetch = async (input, init) => {
    capturedRequest = {
      url: String(input),
      headers: init?.headers,
    };
    return new Response(
      JSON.stringify({
        Response: {
          Credentials: {
            TmpSecretId: 'tmp-secret-id',
            TmpSecretKey: 'tmp-secret-key',
            Token: 'tmp-token',
          },
          ExpiredTime: Math.floor(Date.parse('2026-08-07T01:20:00Z') / 1000),
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };

  try {
    const { issueCosUploadCredentials } =
      await import('../../src/modules/media/cos-sts.ts');
    const result = await issueCosUploadCredentials({
      bucket: environment.COS_BUCKET,
      region: environment.COS_REGION,
      key: 'assignment-media/actor-1/asset-2/original.mp4',
      durationSeconds: 600,
      now: new Date('2026-08-07T01:10:00Z'),
    });

    assert.equal(result.credentials.tmpSecretId, 'tmp-secret-id');
    assert.equal(capturedRequest.url, 'https://sts.tencentcloudapi.com');
    assert.match(
      capturedRequest.headers.Authorization,
      /Credential=secret-id-only-for-test\/2026-08-07\/sts\/tc3_request/
    );
    assert.match(
      capturedRequest.headers.Authorization,
      /SignedHeaders=content-type;host,/
    );
    assert.doesNotMatch(
      capturedRequest.headers.Authorization,
      /Credential=.*\/20260807\/sts\/tc3_request/
    );
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of previousEnvironment) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('COS STS errors do not expose provider messages', async () => {
  const source = await read('src/modules/media/cos-sts.ts');
  assert.doesNotMatch(source, /Error\?\.Message\s*\|\|/);
  assert.match(source, /COS 临时凭据签发失败，请检查 COS 配置后重试/);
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
        declaredSizeBytes: 1024 * 1024 * 1024 + 1,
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
  await assert.rejects(
    () =>
      authorizeAssignmentVideoUpload({
        ...base,
        filename: 'demo.mp4',
        mimeType: 'video/webm',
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

test('prodlike compose passes COS configuration without embedded credentials', async () => {
  const [compose, example] = await Promise.all([
    read('compose.prodlike.yml'),
    read('deploy/compose.env.example'),
  ]);
  for (const name of [
    'COS_BUCKET',
    'COS_REGION',
    'COS_SECRET_ID',
    'COS_SECRET_KEY',
  ]) {
    assert.ok(compose.includes(name + ': ${' + name + '-}'));
    assert.match(example, new RegExp(`^${name}=$`, 'm'));
  }
});

test('video authorization obtains COS credentials before creating DB state', async () => {
  const [source, direct] = await Promise.all([
    read('src/modules/media/assignment-upload.ts'),
    read('src/modules/media/direct-upload.ts'),
  ]);
  const authorize = source.slice(
    source.indexOf('export async function authorizeAssignmentVideoUpload')
  );
  const credentialIssue = source.indexOf('authorizeDirectVideoUpload');
  const grant = direct.indexOf(
    'grant = await (input.createGrant || defaultCosGrant)'
  );
  const assetTransaction = direct.indexOf(
    'const result = await db().transaction'
  );
  assert.ok(credentialIssue >= 0, 'assignment must use shared direct service');
  assert.match(direct, /issueCosUploadCredentials/);
  assert.ok(
    assetTransaction >= 0,
    'authorization must create state transactionally'
  );
  assert.ok(
    grant >= 0 && grant < assetTransaction,
    'failed COS/STS authorization must not leave an asset or session behind'
  );
  assert.match(authorize, /authorizeDirectVideoUpload/);
});

test('assignment video authorization uses the shared COS provider', async () => {
  const source = await read('src/modules/media/assignment-upload.ts');
  const authorize = source.slice(
    source.indexOf('export async function authorizeAssignmentVideoUpload'),
    source.indexOf('export type HeadObjectResult')
  );
  assert.match(authorize, /authorizeDirectVideoUpload/);
  assert.doesNotMatch(authorize, /assignment_video_upload_provider/);
  assert.match(authorize, /directVideoObjectKey\('assignment'/);
});

test('video confirmation fails closed when object Content-Type is missing or mismatched', async () => {
  const { assertAssignmentVideoObjectMatches } =
    await import('../../src/modules/media/assignment-upload.ts');
  const base = {
    declaredSizeBytes: 100,
    mimeType: 'video/mp4',
  };
  assert.doesNotThrow(() =>
    assertAssignmentVideoObjectMatches({
      ...base,
      head: { exists: true, sizeBytes: 100, contentType: 'video/mp4' },
    })
  );
  for (const contentType of [null, 'video/webm']) {
    assert.throws(
      () =>
        assertAssignmentVideoObjectMatches({
          ...base,
          head: { exists: true, sizeBytes: 100, contentType },
        }),
      (error) => error.code === 'MEDIA_UPLOAD_CONFIRM_MISMATCH'
    );
  }
});

test('assignment quotas and terminal sessions are assignment-scoped and cleanup-safe', async () => {
  const [source, direct] = await Promise.all([
    read('src/modules/media/assignment-upload.ts'),
    read('src/modules/media/direct-upload.ts'),
  ]);
  const quota = source.slice(
    source.indexOf('async function countScopeUnboundAssets'),
    source.indexOf('async function assertAssignmentActive')
  );
  const confirm = source.slice(
    source.indexOf('export async function confirmAssignmentVideoUpload'),
    source.indexOf('export type CancelAssignmentVideoUploadInput')
  );
  const cancel = source.slice(
    source.indexOf('export async function cancelAssignmentVideoUpload'),
    source.indexOf('async function isAssetReferenced')
  );
  const cleanup = source.slice(
    source.indexOf('export async function cleanupAssignmentMedia')
  );

  assert.match(quota, /mediaUploadSession\.scopeId, input\.assignmentId/);
  assert.match(quota, /excludeAssetId/);
  const directConfirm = direct.slice(
    direct.indexOf('export async function confirmDirectVideoUpload'),
    direct.indexOf('export type CancelDirectVideoUploadInput')
  );

  assert.match(source, /authorizeDirectVideoUpload/);
  assert.match(directConfirm, /session\.kind !== 'video'/);
  assert.match(directConfirm, /status: 'processing'/);
  assert.match(confirm, /jobKind: 'video-scan'/);
  assert.match(cancel, /cancelDirectVideoUpload/);
  assert.match(direct, /deleteObject/);
  for (const status of ["'failed'", "'expired'", "'cancelled'"]) {
    assert.match(cleanup, new RegExp(status));
  }
  assert.match(cleanup, /session\.status === 'pending'/);
});

test('assignment media access selects bucket class and verifies admin course ownership', async () => {
  const [service, route] = await Promise.all([
    read('src/modules/media/assignment-access.ts'),
    read(
      'src/routes/api/admin/courses/$courseId/assignments/$assignmentId/media/$assetId/access.ts'
    ),
  ]);
  assert.match(service, /bucketClass:\s*mediaAsset\.bucketClass/);
  assert.match(service, /courseId:\s*string/);
  assert.match(service, /eq\(assignment\.courseId, input\.courseId\)/);
  assert.match(route, /courseId:\s*params\.courseId/);
});

test('non-video validation and scanning are inside the temp-file cleanup boundary', async () => {
  const source = await read('src/modules/media/assignment-upload.ts');
  const handler = source.slice(
    source.indexOf('export async function createAssignmentNonVideoUpload'),
    source.indexOf('export type AssignmentVideoAuthorization')
  );
  assert.ok(handler.indexOf('try {') < handler.indexOf('readFileHeader'));
  assert.ok(handler.indexOf('try {') < handler.indexOf('scanner.scan'));
  assert.match(handler, /finally\s*\{[\s\S]*removeParsedUpload/);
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
  assert.match(quota, /ASSIGNMENT_MEDIA_MAX_COUNT/);
  assert.match(quota, /ASSIGNMENT_MEDIA_TOTAL_BYTES/);
  assert.match(quota, /for\('update'\)/);
});

test('pending cleanup includes legacy private attachments', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const cleanup = service.slice(
    service.indexOf('export async function cleanupAssignmentMedia')
  );
  assert.match(cleanup, /startsWith\('attachments\/'\)/);
});
