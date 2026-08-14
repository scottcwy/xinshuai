/**
 * 作业案例附件预览与播放规格 v1（assignment-attachment-preview-v1）契约测试。
 * 覆盖：单附件 access 双 URL（inline 无 attachment 头/Range、download 带 attachment 头、
 * TTL 一致、type 保留 + kind 新增）；管理端新路由权限/归属/ready/未删/限流；
 * 前端模式无关（批量缓存命中直渲、miss 单端点兜底、降级重试/下载、不自动播放）。
 */
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

async function exists(path) {
  await access(new URL(path, root));
}

const LEARNER_ACCESS_ROUTE =
  'src/routes/api/me/assignment-version-attachments/$attachmentId/access.ts';
const ADMIN_ACCESS_ROUTE =
  'src/routes/api/admin/courses/$courseId/assignments/$assignmentId/assignment-version-attachments/$attachmentId/access.ts';

test('单附件 access 返回双 URL：inline 无 attachment 头、download 带 attachment 头、同 TTL、type 保留 + kind 新增', async () => {
  const service = await read('src/modules/media/download-service.ts');

  assert.match(service, /signAttachmentAccess/);
  assert.match(service, /inlineUrl/);
  assert.match(service, /downloadUrl/);
  assert.match(service, /mimeType: context\.asset\.mimeType/);
  assert.match(service, /kind: context\.asset\.kind/);
  assert.match(service, /type: context\.attachment\.type/);
  const accessSection = service.slice(
    service.indexOf('async function signAttachmentAccess')
  );
  // 两条 URL 使用同一 TTL 常量签发（同 TTL 同签发）。
  const ttlUsages = accessSection.match(
    /expiresInSeconds: ATTACHMENT_DOWNLOAD_TTL_SECONDS/g
  );
  assert.ok(
    ttlUsages && ttlUsages.length >= 2,
    'inline/download 应共用 TTL 常量'
  );
  // inline 不带 attachment 头（无 response-content-disposition），download 带。
  const inlineSign = accessSection.match(
    /createR2SignedGetUrl\(\{[\s\S]*?bucketClass: 'private-business',[\s\S]*?key: context\.asset\.sourceKey,[\s\S]*?expiresInSeconds: ATTACHMENT_DOWNLOAD_TTL_SECONDS,[\s\S]*?\}\)/
  );
  assert.ok(inlineSign, '应存在 inline 签名调用');
  assert.doesNotMatch(inlineSign[0], /responseContentDisposition/);
  const downloadSign = accessSection.match(
    /createR2SignedGetUrl\(\{[\s\S]*?responseContentDisposition: contentDisposition\(filename\)[\s\S]*?\}\)/
  );
  assert.ok(downloadSign, '应存在 download 签名调用（带 attachment 头）');
});

test('学员端单附件 access 路由沿用权限校验并返回扩展结构', async () => {
  const route = await read(LEARNER_ACCESS_ROUTE);
  const service = await read('src/modules/media/download-service.ts');

  assert.match(route, /requireActiveSessionUser/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(route, /enforceDbRateLimit/);
  assert.match(route, /issueLearnerAssignmentAttachmentAccess/);
  // 返回结构由 service 扩展：inlineUrl/downloadUrl/expiresAt/mimeType/kind/type。
  assert.match(service, /issueLearnerAssignmentAttachmentAccess/);
  assert.match(service, /LESSON_LOCKED/);
  assert.match(service, /COURSE_ACCESS_REQUIRED/);
});

test('attachment-access 三端点默认阈值统一 300/h（与 B2 契约一致，env 覆盖保留）', async () => {
  const routes = [
    'src/routes/api/me/assignment-version-attachments/$attachmentId/access.ts',
    'src/routes/api/me/assignments/$assignmentId/media/$assetId/access.ts',
    'src/routes/api/me/submission-attachments/$attachmentId/download-token.ts',
  ];
  for (const path of routes) {
    const source = await read(path);
    assert.match(
      source,
      /limit: Number\(envConfigs\.assignment_media_access_rate_limit\) \|\| 300/,
      path
    );
    assert.match(
      source,
      /key: `attachment-access:\$\{current\.user\.id\}`/,
      path
    );
  }
});

test('管理端新路由存在：requireCoursePermission(assignments.read) + 限流 attachment-access 300/h', async () => {
  await exists(ADMIN_ACCESS_ROUTE);
  const route = await read(ADMIN_ACCESS_ROUTE);

  assert.match(route, /requireCoursePermission/);
  assert.match(route, /'assignments\.read'/);
  assert.match(route, /key: `attachment-access:\$\{current\.user\.id\}`/);
  assert.match(
    route,
    /limit: Number\(envConfigs\.assignment_media_access_rate_limit\) \|\| 300/
  );
  assert.match(route, /windowMs: 60 \* 60 \* 1000/);
  assert.match(route, /respErr\('RATE_LIMITED'/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(route, /issueAdminAssignmentAttachmentAccess/);
  assert.match(route, /courseId: params\.courseId/);
  assert.match(route, /assignmentId: params\.assignmentId/);
  assert.match(route, /attachmentId: params\.attachmentId/);
});

test('管理端服务：附件归属课程作业 + asset ready/未删 + 已删作业/课程过滤，无章节/availableFrom 校验', async () => {
  const service = await read('src/modules/media/download-service.ts');
  const route = await read(ADMIN_ACCESS_ROUTE);

  assert.match(service, /issueAdminAssignmentAttachmentAccess/);
  assert.match(service, /options\.assignmentId/);
  assert.match(service, /eq\(assignment\.id, options\.assignmentId\)/);
  assert.match(service, /eq\(assignment\.courseId, options\.courseId\)/);
  assert.match(service, /isNull\(mediaAsset\.deletedAt\)/);
  assert.match(service, /isNull\(assignment\.deletedAt\)/);
  assert.match(service, /isNull\(course\.deletedAt\)/);
  assert.match(service, /context\.asset\.status !== 'ready'/);
  // 管理端签发复用同一双 URL 签名。
  assert.match(service, /return signAttachmentAccess\(context\);/);
  // 管理端路径不得引入章节/availableFrom 逻辑（教师管理视角）。
  assert.doesNotMatch(route, /LESSON_LOCKED/);
  assert.doesNotMatch(route, /availableFrom/);
  const adminSection = service.slice(
    service.indexOf('issueAdminAssignmentAttachmentAccess')
  );
  assert.doesNotMatch(adminSection, /LESSON_LOCKED/);
  assert.doesNotMatch(adminSection, /availableFrom/);
});

test('LearnerAssignmentAttachment.type 包含 attachment（fallback 不再只有 image|video）', async () => {
  const source = await read('src/lib/learner-academy.ts');
  assert.match(source, /type: 'image' \| 'video' \| 'attachment'/);
});

test('前端模式无关：批量缓存键 + 单端点兜底 + 降级重试/下载', async () => {
  const accessModule = await read('src/components/media/attachment-access.ts');
  const card = await read('src/components/media/attachment-card.tsx');

  assert.match(accessModule, /\['assignment-media-access', assignmentId\]/);
  assert.match(accessModule, /isAttachmentAccessExpired/);
  assert.match(card, /isAttachmentAccessExpired\(data\.expiresAt\)/);
  assert.match(accessModule, /api\/me\/assignment-version-attachments/);
  assert.match(
    accessModule,
    /api\/admin\/courses\/\$\{encodeURIComponent\(input\.courseId \?\? ''\)\}\/assignments/
  );
  assert.match(card, /RotateCw/);
  assert.match(card, /Download/);
  assert.match(card, /点击重试/);
  assert.match(card, /不白屏/);
  assert.match(card, /MediaPreviewDialog/);
});

test('前端预览：视频不自动播放、preload=metadata、弹窗内保留下载', async () => {
  const dialog = await read('src/components/media/media-preview-dialog.tsx');
  const card = await read('src/components/media/attachment-card.tsx');

  assert.match(dialog, /@\/components\/ui\/dialog/);
  assert.match(dialog, /controls/);
  assert.match(dialog, /playsInline/);
  assert.match(dialog, /preload="metadata"/);
  assert.doesNotMatch(dialog, /autoPlay\s*=/);
  assert.match(dialog, /Download/);
  assert.match(dialog, /downloadUrl/);
  // 附件卡片视频首帧缩略图：muted + playsInline + preload="metadata"，不得 preload="auto"。
  assert.match(card, /muted/);
  assert.match(card, /playsInline/);
  assert.match(card, /preload="metadata"/);
  assert.doesNotMatch(card, /preload="auto"/);
});

test('正文 readonly-doc：图片点击放大、视频应用内播放（不再新标签页）', async () => {
  const source = await read('src/components/editor/readonly-doc.tsx');

  assert.match(source, /MediaPreviewDialog/);
  assert.match(source, /onOpenPreview/);
  assert.match(source, /cursor-zoom-in/);
  assert.match(source, /kind: 'video'/);
  // assetVideo 节点不应再包裹 target="_blank" 链接。
  const videoSection = source.slice(
    source.indexOf("node.type === 'assetVideo'")
  );
  assert.doesNotMatch(videoSection, /target="_blank"/);
});
