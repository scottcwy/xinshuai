/**
 * Assignment video ready-polling contract (spec:
 * docs/specs/assignment-video-cell-attachment-v1.md).
 *
 * The editor must keep a confirmed video upload in `processing`, poll the
 * status route until `ready`, then insert the assetVideo node. This file
 * verifies the polling helper behavior and the static route/access contracts.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const SCOPE = { scope: 'learner', assignmentId: 'assignment-1' };

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify({ code: 0, message: 'ok', data }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function withFetchMock(handler, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const result = await handler(String(url), init);
    return result instanceof Response ? result : jsonResponse(result);
  };
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test('waitForAssignmentVideoReady resolves when the asset becomes ready', async () => {
  const { waitForAssignmentVideoReady } =
    await import('../../src/components/editor/media-upload.ts');
  let calls = 0;
  await withFetchMock(
    async () => {
      calls += 1;
      return {
        asset: { id: 'a1', status: calls < 3 ? 'processing' : 'ready' },
      };
    },
    () =>
      waitForAssignmentVideoReady(SCOPE, 'a1', {
        intervalMs: 1,
        timeoutMs: 5000,
      })
  );
  assert.equal(calls, 3, 'must poll until ready');
});

test('waitForAssignmentVideoReady rejects with the asset error on failure', async () => {
  const { waitForAssignmentVideoReady } =
    await import('../../src/components/editor/media-upload.ts');
  await assert.rejects(
    withFetchMock(
      async () => ({
        asset: {
          id: 'a1',
          status: 'failed',
          errorCode: 'MEDIA_FFPROBE_UNAVAILABLE',
          errorMessage: '媒体文件安全扫描失败',
        },
      }),
      () =>
        waitForAssignmentVideoReady(SCOPE, 'a1', {
          intervalMs: 1,
          timeoutMs: 5000,
        })
    ),
    /媒体文件安全扫描失败/
  );
});

test('waitForAssignmentVideoReady aborts on user cancellation', async () => {
  const { waitForAssignmentVideoReady } =
    await import('../../src/components/editor/media-upload.ts');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    withFetchMock(
      async () => ({ asset: { id: 'a1', status: 'processing' } }),
      () =>
        waitForAssignmentVideoReady(SCOPE, 'a1', {
          signal: controller.signal,
          intervalMs: 1,
          timeoutMs: 5000,
        })
    ),
    (error) => error instanceof DOMException && error.name === 'AbortError'
  );
});

test('waitForAssignmentVideoReady times out when processing never finishes', async () => {
  const { waitForAssignmentVideoReady } =
    await import('../../src/components/editor/media-upload.ts');
  await assert.rejects(
    withFetchMock(
      async () => ({ asset: { id: 'a1', status: 'processing' } }),
      () =>
        waitForAssignmentVideoReady(SCOPE, 'a1', {
          intervalMs: 1,
          timeoutMs: 30,
        })
    ),
    /视频处理超时/
  );
});

test('status routes exist for learner and admin scopes with GET', async () => {
  const [learner, admin, service] = await Promise.all([
    read(
      'src/routes/api/me/assignments/$assignmentId/media/$assetId/status.ts'
    ),
    read(
      'src/routes/api/admin/courses/$courseId/assignments/$assignmentId/media/$assetId/status.ts'
    ),
    read('src/modules/media/assignment-access.ts'),
  ]);
  assert.match(learner, /handlers: \{ GET \}/);
  assert.match(learner, /getAssignmentMediaStatus/);
  assert.match(learner, /assertLearnerAssignmentMediaScope/);
  assert.match(admin, /handlers: \{ GET \}/);
  assert.match(admin, /getAssignmentMediaStatus/);
  assert.match(admin, /requireCoursePermission/);
  assert.match(service, /getAssignmentMediaStatus/);
  assert.match(service, /ownerUserId === input\.userId/);
  assert.match(service, /createdBy === input\.userId/);
});

test('editor waits for ready after confirm; read-only preview opens inline with separate download (R4)', async () => {
  const [upload, editor, readonly, previewDialog] = await Promise.all([
    read('src/components/editor/media-upload.ts'),
    read('src/components/editor/assignment-editor.tsx'),
    read('src/components/editor/readonly-doc.tsx'),
    read('src/components/media/media-preview-dialog.tsx'),
  ]);
  assert.match(upload, /waitForAssignmentVideoReady/);
  assert.match(
    upload,
    /await waitForAssignmentVideoReady\(scope, confirmResult\.assetId/
  );
  assert.match(upload, /status: 'ready'/);
  // 编辑器节点视图保留独立下载入口
  assert.match(editor, /getMediaUrl\(assetId, 'download'\)/);
  assert.match(editor, /aria-label="下载视频"/);
  // 只读正文（B3 契约 docs/specs/assignment-attachment-preview-v1.md）：
  // 点击首帧/图片打开统一 MediaPreviewDialog 应用内预览（inlineUrl），不再新标签页；
  // 下载仍为独立入口（getMediaUrl download + window.open）。
  assert.match(readonly, /MediaPreviewDialog/);
  assert.match(readonly, /onOpenPreview\?\.\(\{/);
  assert.match(readonly, /inlineUrl: state\.url/);
  assert.match(readonly, /aria-label=\{`播放\$\{caption \|\| '视频'\}`\}/);
  assert.match(readonly, /getMediaUrl\(assetId, 'download'\)/);
  assert.match(readonly, /window\.open\(url, '_blank', 'noopener'\)/);
  assert.doesNotMatch(readonly, /href=\{state\.url\}/);
  assert.doesNotMatch(readonly, /event\.preventDefault\(\)\;\s*download\(\)/);
  // 弹窗内保留独立下载（downloadUrl 直开；懒取场景由宿主 onDownload 兜底）
  assert.match(
    previewDialog,
    /window\.open\(item\.downloadUrl, '_blank', 'noopener'\)/
  );
  assert.match(previewDialog, /onDownload\?\.\(item\)/);
});

test('waitForAssignmentVideoReady stops immediately on MEDIA_JOB_CANCELLED', async () => {
  const { waitForAssignmentVideoReady, MEDIA_JOB_CANCELLED } =
    await import('../../src/components/editor/media-upload.ts');
  let calls = 0;
  await assert.rejects(
    withFetchMock(
      async () => {
        calls += 1;
        return {
          asset: {
            id: 'a1',
            status: 'failed',
            errorCode: MEDIA_JOB_CANCELLED,
            errorMessage: '管理员取消',
          },
        };
      },
      () =>
        waitForAssignmentVideoReady(SCOPE, 'a1', {
          intervalMs: 1,
          timeoutMs: 5000,
        })
    ),
    (error) =>
      error instanceof Error &&
      error.message === '视频处理已取消' &&
      error.code === MEDIA_JOB_CANCELLED
  );
  assert.equal(calls, 1, 'polling must stop immediately after cancellation');
});

test('cancelAssignmentVideoProcessing posts to the learner cancel-processing route', async () => {
  const { cancelAssignmentVideoProcessing } =
    await import('../../src/components/editor/media-upload.ts');
  let calledUrl = null;
  let calledBody = null;
  await withFetchMock(
    async (url, init) => {
      calledUrl = url;
      calledBody = init?.body ? JSON.parse(String(init.body)) : null;
      return {
        asset: { id: 'a1', status: 'failed', errorCode: 'MEDIA_JOB_CANCELLED' },
      };
    },
    () => cancelAssignmentVideoProcessing(SCOPE, 'a1', '用户取消')
  );
  assert.equal(
    calledUrl,
    '/api/me/assignments/assignment-1/media/a1/cancel-processing'
  );
  assert.deepEqual(calledBody, { reason: '用户取消' });
});

test('editor marks video processing right after confirm so cancel stays reachable', async () => {
  const { MEDIA_JOB_CANCELLED } =
    await import('../../src/components/editor/media-upload.ts');
  const source = await read('src/components/editor/media-upload.ts');
  assert.equal(MEDIA_JOB_CANCELLED, 'MEDIA_JOB_CANCELLED');

  // confirm 成功后、轮询开始前通过 onProcessing 回调置 processing + assetId
  assert.match(source, /onProcessing\?: \(assetId: string\) => void/);
  assert.match(source, /onProcessing\?\.\(confirmResult\.assetId\)/);
  assert.match(source, /status: 'processing', assetId/);
  // 轮询取消（MEDIA_JOB_CANCELLED）置 cancelled + 已取消
  assert.match(
    source,
    /error as \{ code\?: string \}\)\?\.code === MEDIA_JOB_CANCELLED/
  );
  assert.match(source, /status: 'cancelled', message: '已取消'/);

  // learner 走既有作业端端点；admin 走作业域管理端端点（lifecycle-fix-v1 §4.5）
  assert.match(source, /if \(!item\.scope\) \{/);
  assert.match(source, /item\.scope\.scope === 'learner'/);
  assert.match(source, /item\.scope\.scope === 'admin'/);
  // R2-b：取消守卫放宽到 error 项（有 assetId 即可尝试，结果以服务端状态为准）
  assert.match(source, /if \(!item \|\| !item\.assetId\)/);
  assert.match(
    source,
    /item\.status !== 'processing' && item\.status !== 'error'/
  );
});

test('UploadRow renders the cancelled label and shows cancel for any scoped processing upload', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /item\.status === 'cancelled'/);
  assert.match(editor, /item\.message \|\| '已取消'/);
  assert.match(editor, /item\.scope \? \(/);
  assert.match(editor, /aria-label="取消处理"/);
});
