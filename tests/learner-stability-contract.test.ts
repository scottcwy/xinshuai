import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = (path: string) =>
  readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const editorSource = await read('src/components/editor/assignment-editor.tsx');
const mediaUploadSource = await read('src/components/editor/media-upload.ts');
const workspaceSource = await read(
  'src/components/learner/assignment-workspace.tsx'
);
const hlsSource = await read('src/components/learner/hls-player.tsx');
const accessSource = await read('src/routes/learn/access.tsx');
const lessonSource = await read(
  'src/routes/learn/courses/$courseId/lessons/$lessonId.tsx'
);
const outlineSource = await read('src/components/learner/course-outline.tsx');

test('R2 upload watchdog constants and error recovery anchors stay wired', () => {
  assert.match(mediaUploadSource, /UPLOAD_CONFIRM_WATCHDOG_MS = 60 \* 1000/);
  assert.match(mediaUploadSource, /withConfirmWatchdog\(/);
  // error 项可尝试取消（processing 或 error），成功后解除失败态
  assert.match(
    mediaUploadSource,
    /item\.status !== 'processing' && item\.status !== 'error'/
  );
  assert.match(mediaUploadSource, /status: 'cancelled', message: '已取消'/);
  // B1：cancelled 项保留移除入口（取消后 failed 资产可 DELETE）
  assert.match(editorSource, /item\.status === 'cancelled'/);
  // error 项（有 assetId）显示取消处理按钮
  assert.match(editorSource, /item\.assetId && item\.scope/);
  // 提交区上浮失败原因
  assert.match(workspaceSource, /m\['learner\.assignment\.media_failed'\]\(/);
});

test('R6 empty body disables submit and R9 confirm dialog anchors stay wired', () => {
  assert.match(workspaceSource, /!editorDocHasText\(doc\)/s);
  assert.match(
    workspaceSource,
    /m\['learner\.assignment\.empty_body_hint'\]\(\)/
  );
  assert.match(
    workspaceSource,
    /m\['learner\.assignment\.confirm_title'\]\(\)/
  );
  assert.match(
    workspaceSource,
    /m\['learner\.assignment\.confirm_submit'\]\(\)/
  );
});

test('R7 player prepare watchdog and retry anchors stay wired', () => {
  assert.match(hlsSource, /VIDEO_PREPARE_TIMEOUT_MS = 30_000/);
  assert.match(hlsSource, /m\['learner\.player\.prepare_timeout'\]\(\)/);
  assert.match(hlsSource, /m\['learner\.player\.retry'\]\(\)/);
});

test('R8 access fallback hides raw course UUID', () => {
  assert.match(accessSource, /m\['learner\.access\.course_unavailable'\]\(\)/);
  assert.match(accessSource, /grant\.courseId\.slice\(-8\)/);
  assert.doesNotMatch(accessSource, /课程 ID：\{grant\.courseId\}/);
});

test('R5 uncomplete entry and R3 watched label anchors stay wired', () => {
  assert.match(lessonSource, /m\['learner\.lesson\.uncomplete'\]\(\)/);
  assert.match(lessonSource, /completed: false/);
  assert.match(outlineSource, /m\['learner\.course\.watched'\]\(\)/);
});
