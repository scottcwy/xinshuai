import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  assertAdminVideoAuthorization,
  assertAdminVideoConfirmResponse,
  uploadAdminVideo,
} from '../src/lib/admin-media-video-upload';
import { assertCosUploadNotExpired } from '../src/lib/cos-client';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

const authorization = {
  sessionId: 'session-1',
  assetId: 'asset-1',
  key: 'media/source/asset-1/original.mp4',
  bucket: 'private-bucket-1250000000',
  region: 'ap-nanjing',
  credentials: {
    tmpSecretId: 'tmp-id',
    tmpSecretKey: 'tmp-key',
    token: 'session-token',
  },
  // 相对当前时间生成，避免测试夹具过期导致授权校验提前失败。
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
};

function uploadInput(
  overrides: Partial<Parameters<typeof uploadAdminVideo>[0]> = {}
) {
  return {
    file: new File([Buffer.from('video')], 'demo.mp4', {
      type: 'video/mp4',
    }),
    title: '演示视频',
    idempotencyKey: 'idempotency-1',
    signal: new AbortController().signal,
    ...overrides,
  };
}

test('admin video authorization requires the frozen temporary credential fields', () => {
  const parsed = assertAdminVideoAuthorization(authorization);

  assert.equal(parsed.key, authorization.key);
  assert.equal(parsed.expiresAt, authorization.expiresAt);
  assert.throws(
    () =>
      assertAdminVideoAuthorization({
        ...authorization,
        credentials: { ...authorization.credentials, tmpSecretKey: '' },
      }),
    /视频上传授权响应无效/
  );
  assert.throws(
    () =>
      assertAdminVideoAuthorization({
        ...authorization,
        expiresAt: '',
      }),
    /视频上传授权响应无效/
  );
});

test('admin video upload authorizes, uploads, confirms once, and reports processing', async () => {
  const calls: string[] = [];
  const progress: string[] = [];
  let authorizeBody: unknown;
  let confirmBody: unknown;

  const result = await uploadAdminVideo({
    ...uploadInput(),
    onProgress: ({ phase, percent }) => progress.push(`${phase}:${percent}`),
    dependencies: {
      authorize: async (body) => {
        calls.push('authorize');
        authorizeBody = body;
        return authorization;
      },
      uploadToCos: async ({ onProgress }) => {
        calls.push('cos');
        onProgress(45);
        onProgress(100);
      },
      confirm: async (body) => {
        calls.push('confirm');
        confirmBody = body;
        return {
          asset: {
            id: authorization.assetId,
            kind: 'video',
            status: 'processing',
            mimeType: 'video/mp4',
          },
        };
      },
      cancel: async () => {
        calls.push('cancel');
      },
    },
  });

  assert.deepEqual(calls, ['authorize', 'cos', 'confirm']);
  assert.deepEqual(authorizeBody, {
    filename: 'demo.mp4',
    mimeType: 'video/mp4',
    sizeBytes: 5,
    title: '演示视频',
    idempotencyKey: 'idempotency-1',
  });
  assert.deepEqual(confirmBody, { sessionId: authorization.sessionId });
  assert.equal(result.assetId, authorization.assetId);
  assert.deepEqual(progress, [
    'authorizing:0',
    'uploading:0',
    'uploading:45',
    'uploading:100',
    'confirming:100',
    'processing:100',
  ]);
});

test('admin video upload cancels the session after a network failure', async () => {
  const cancelRequests: unknown[] = [];

  await assert.rejects(
    uploadAdminVideo({
      ...uploadInput(),
      dependencies: {
        authorize: async () => authorization,
        uploadToCos: async () => {
          throw new Error('network offline');
        },
        confirm: async () => {
          throw new Error('confirm must not run');
        },
        cancel: async (body) => {
          cancelRequests.push(body);
        },
      },
    }),
    /network offline/
  );

  assert.deepEqual(cancelRequests, [
    { sessionId: authorization.sessionId, reason: '上传失败' },
  ]);
});

test('admin video upload cancels the session when confirm fails', async () => {
  const cancelRequests: unknown[] = [];

  await assert.rejects(
    uploadAdminVideo({
      ...uploadInput(),
      dependencies: {
        authorize: async () => authorization,
        uploadToCos: async () => undefined,
        confirm: async () => {
          throw new Error('confirm unavailable');
        },
        cancel: async (body) => {
          cancelRequests.push(body);
        },
      },
    }),
    /confirm unavailable/
  );

  assert.deepEqual(cancelRequests, [
    { sessionId: authorization.sessionId, reason: '上传失败' },
  ]);
});

test('admin video upload cancels an authorization that is already expired', async () => {
  const cancelRequests: unknown[] = [];

  await assert.rejects(
    uploadAdminVideo({
      ...uploadInput(),
      dependencies: {
        authorize: async () => ({
          ...authorization,
          expiresAt: '2000-01-01T00:00:00.000Z',
        }),
        uploadToCos: async () => {
          throw new Error('COS upload must not run');
        },
        confirm: async () => {
          throw new Error('confirm must not run');
        },
        cancel: async (body) => {
          cancelRequests.push(body);
        },
      },
    }),
    /MEDIA_UPLOAD_SESSION_EXPIRED|过期/
  );

  assert.deepEqual(cancelRequests, [
    { sessionId: authorization.sessionId, reason: '授权过期' },
  ]);
});

test('admin video upload cancels with the user reason after abort', async () => {
  const controller = new AbortController();
  const cancelRequests: unknown[] = [];

  await assert.rejects(
    uploadAdminVideo({
      ...uploadInput({ signal: controller.signal }),
      dependencies: {
        authorize: async () => authorization,
        uploadToCos: async () => {
          controller.abort();
          throw new DOMException('upload aborted', 'AbortError');
        },
        confirm: async () => ({
          asset: {
            id: authorization.assetId,
            kind: 'video',
            status: 'processing',
            mimeType: 'video/mp4',
          },
        }),
        cancel: async (body) => {
          cancelRequests.push(body);
        },
      },
    }),
    (error: unknown) =>
      error instanceof DOMException && error.name === 'AbortError'
  );

  assert.deepEqual(cancelRequests, [
    { sessionId: authorization.sessionId, reason: '用户取消' },
  ]);
});

test('admin video confirmation rejects a ready asset so processing remains visible', () => {
  assert.throws(
    () =>
      assertAdminVideoConfirmResponse(
        {
          asset: {
            id: authorization.assetId,
            kind: 'video',
            status: 'ready',
            mimeType: 'video/mp4',
          },
        },
        'video/mp4'
      ),
    /processing|处理中/
  );
});

test('expired STS authorization is rejected before COS upload', () => {
  assert.throws(
    () =>
      assertCosUploadNotExpired(
        '2026-08-07T00:00:00.000Z',
        Date.parse('2026-08-07T00:01:00.000Z')
      ),
    /MEDIA_UPLOAD_SESSION_EXPIRED|过期/
  );
});

test('admin media page keeps image FormData separate from the video direct-upload endpoints', async () => {
  const source = await read('src/routes/admin/media.tsx');

  assert.match(source, /uploadAdminVideo/);
  assert.match(source, /\/api\/admin\/media-assets\/video\/authorize/);
  assert.match(source, /\/api\/admin\/media-assets\/video\/confirm/);
  assert.match(source, /\/api\/admin\/media-assets\/video\/cancel/);
  assert.match(source, /input\.kind === 'image'/);
  assert.doesNotMatch(source, /body\.append\('kind', input\.kind\)/);
});

test('admin video dialog exposes progress, cancellation, and retry states', async () => {
  const source = await read('src/routes/admin/-media-upload-dialog.tsx');

  assert.match(source, /视频上传进度/);
  assert.match(source, /取消上传/);
  assert.match(source, /onRetry=\{onRetry\}/);
  assert.match(source, /处理中/);
});
