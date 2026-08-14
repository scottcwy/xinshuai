# 作业案例附件预览与播放规格 v1（修订 v3，已吸收二轮审查）

> 状态：`FROZEN`（B3 已合入 main/dev `569bddb`，经 E2E 与契约测试验收）
>
> 关联规格：`docs/specs/media-access-batch-and-rate-limit-v1.md`（批量签发端点为**权威契约**：POST `/api/me/assignments/{assignmentId}/media-access`，返回 `media[] + attachments[]`，字段 `id/kind/mimeType/inlineUrl/downloadUrl/expiresAt`）。
> 本规格解决「作业案例附件不能直接查看」：附件列表无预览、正文图片不可放大、正文视频无应用内播放器。

## 1. 背景与目标（精确现状）

- 现状（与代码事实一致）：
  1. **作业案例附件列表**（`assignment-version-attachments`）：图片显示缩略图、视频显示首帧缩略图，点击打开统一 `MediaPreviewDialog`（图片放大、视频应用内播放、不自动播放），弹窗内保留独立「下载」；
  2. **正文（contentDoc）图片**：`readonly-doc.tsx` 内联 `<img>` 渲染，点击打开放大弹窗（`onOpenPreview` + `MediaPreviewDialog`）；
  3. **正文（contentDoc）视频**：`readonly-doc.tsx` 点击首帧打开**应用内播放弹窗**（`inlineUrl`），**不再新标签页**；下载为独立按钮（`getMediaUrl(assetId, 'download')` + `window.open(url, '_blank', 'noopener')`）；
  4. 附件列表与 contentDoc 中的附件**同源**（同一批 `assignment-version-attachments`）。
- 目标：**附件列表可预览**（图片点击放大、视频点击应用内播放）、**正文图片可放大**、**正文视频有应用内播放器**（统一 `MediaPreviewDialog`）；不做自动播放。
- 明确不做：视频转码/HLS（附件保持源文件 mp4/webm 直接播放；超大/长视频 seek 体验不在本次范围）、封面文件生成（缩略图用前端 `<video>` 首帧）。

## 2. 范围与边界

### 2.1 REQUIRED

1. **附件凭证支持 inline（后端，依赖批量契约）**：
   - `issueLearnerAssignmentAttachmentAccess` 扩展返回 `inlineUrl`（COS 预签名、无 attachment 头、支持 Range）与 `downloadUrl`（保持 attachment 头），**两者同 TTL、同签发**（同一 COS 预签名，仅 `Content-Disposition` 不同）；返回 `expiresAt / mimeType / kind`；
   - 单附件 `access` 端点（学员端）沿用现有权限校验（当前用户 + 作业可见/本人历史提交 + 章节解锁），返回双 URL（作为批量失败/缓存 miss 的兜底）；
   - **附件凭证纳入批量签发**（关联 spec）：作业页加载时批量端点返回 `attachments[]`；前端**模式无关**：缓存命中直接渲染，缓存 miss 走单端点（见 2.1-4）。
2. **管理端（新增路由 + 权限模型）**：
   - 新增管理端附件 access 路由（如 `POST /api/admin/courses/{courseId}/assignments/{assignmentId}/assignment-version-attachments/{attachmentId}/access`），返回双 URL；
   - 权限模型：`requireCoursePermission(request, courseId, 'assignments.read')` + 附件属于该课程作业 + asset `status='ready'` 且未删除；**管理端不受章节/availableFrom 限制**（老师管理视角）；限流沿用 `attachment-access:{userId}`（300/h，见关联 spec）。
3. **前端附件卡片 + 正文预览（学员端 + 管理端复用同一组件）**：
   - 附件卡片：图片显示缩略图（`<img>` inlineUrl）；视频显示**首帧缩略图**（`<video preload="metadata" muted playsInline>`，不得 `preload="auto"`）；PDF/其他类型显示图标+文件名；
   - 点击打开**统一 `MediaPreviewDialog`**：图片放大；视频 `<video controls playsInline preload="metadata" src={inlineUrl}>`，**不自动播放**（不设置 `autoPlay`）；弹窗内保留「下载」（downloadUrl）；
   - **正文（readonly-doc）接入**：图片节点点击打开放大弹窗；视频节点点击打开应用内播放弹窗（替换 `target="_blank"` 行为）；
   - 弹窗实现**复用项目现有 Dialog 组件**（Radix/Base UI，确保焦点管理/aria/Esc/遮罩关闭/移动端适配）。
4. **前端模式无关（回退）**：附件/正文媒体渲染统一为「读批量缓存 → 命中直接渲染；miss → 走单端点（附件 access / 媒体 access）取 inlineUrl 再渲染」；使附件预览**可独立于批量端点发布**（单端点双 URL 已足够支撑预览）。
5. **kind 派生与类型修复**：`kind` 以 `asset.kind` 为准（`image|video|attachment`）；前端 `LearnerAssignmentAttachment.type` 补 `'attachment'`，fallback 文案修复（PDF/其他显示「附件」而非「视频附件」）。
6. **缓存与失效**：`['assignment-media-access', assignmentId]`；提交成功 invalidate；429 处理与批量 spec 一致（失败不缓存、可重试）；凭证过期后批量 refetch，**refetch 失败降级**：附件显示「点击重试/下载」，不白屏。

### 2.2 非目标

- **提交附件（submission-attachments）预览不在本 spec**：管理端批改弹窗渲染的是提交附件（`/api/admin/submission-attachments/{id}/download-token`），其预览**另立**；本 spec 只覆盖「作业案例附件 + 正文媒体」的预览/播放；
- 视频转码/HLS、封面文件生成（P2 另行评估）；
- 图片缩放/旋转/多图画廊（MVP 仅单图放大）；
- 修改附件数据模型、对象存储、权限模型、`availableFrom` 检查（**不引入** availableFrom 校验，维持现状）；
- COS 预签名 URL 的 Referer 防盗链：**接受风险 + 非目标**（URL 有时效 + 权限校验，签名 URL 无法加 Referer 限制）。

## 3. 数据与接口

- 常量（实现位置）：
  - `src/modules/media/download-service.ts` → 附件签发返回双 URL；`ATTACHMENT_DOWNLOAD_TTL_SECONDS` 沿用；
  - `src/routes/api/me/assignment-version-attachments/$attachmentId/access.ts` → 返回结构扩展；
  - 管理端新增路由（见 2.1-2）；
  - 批量端点（关联 spec）：`attachments[]` 每项 `{ id, kind, mimeType, inlineUrl, downloadUrl, expiresAt }`。
- 响应示例（单附件 access）：
  ```json
  {
    "code": 0,
    "data": {
      "inlineUrl": "…",
      "downloadUrl": "…",
      "expiresAt": "…",
      "mimeType": "video/mp4",
      "kind": "video",
      "type": "video/mp4"
    }
  }
  ```
  - **`type` 字段保留（兼容现有 API.md/TS 类型，标注 deprecated）**，新增 `kind`；`docs/backend/API.md` 同步注明。
- 错误码：`401 UNAUTHORIZED`、`403 COURSE_ACCESS_REQUIRED`、`404 NOT_FOUND`、`409 LESSON_LOCKED`（现有章节锁）、`429 RATE_LIMITED`、`500 INTERNAL_ERROR`；**不含** `ASSIGNMENT_NOT_AVAILABLE`（本 spec 不引入 availableFrom 检查）。

## 4. 验收

- 契约测试：
  - 单附件 access 返回 `inlineUrl`（无 attachment 头、可 Range）与 `downloadUrl`（带 attachment 头），TTL 一致；权限/章节锁/限流校验不变；
  - 管理端新增路由：权限（assignments.read + 附件归属 + ready/未删）生效，返回双 URL；
  - 批量端点 `attachments[]` 只返回当前用户可见附件；章节未解锁附件**不在批量返回中**（与单端点 LESSON_LOCKED 行为一致）；
  - `type` 保留 + `kind` 新增；`LearnerAssignmentAttachment.type` 含 `'attachment'`。
- 行为验证（本地/测试账号）：
  - 附件卡片：图片/视频显示缩略图；**视频首帧断言以 `loadedmetadata` 事件或降级路径为准**（headless Chromium 无 H.264 时不强断像素）；点击图片放大、点击视频应用内播放（不自动播放）、PDF 显示图标+下载；
  - 正文：图片点击放大、视频点击应用内播放（不再新标签页）；
  - 缓存 miss/批量失败：单端点兜底可用；refetch 失败显示重试/下载，不白屏；
  - 管理端（新路由）：可预览/播放/下载。
- 生产验证：发布后人工抽查学员端/管理端附件与正文媒体预览/播放；观察 429 不回升。

## 5. 风险与边界

- **缩略图降级**：视频缩略图加载失败/非 mp4/webm 编解码/iOS 不显示首帧 → 降级为「图标 + 文件名 + 播放按钮」；
- 视频首帧只做 `preload="metadata"`（一次元数据 Range 小请求），不得拉全片；
- 大视频 seek：COS Range 支持，长视频 seek 延迟可能明显（不做转码，已知限制）；
- **批量整体失败 × 章节锁定**：章节未解锁附件不进批量返回；单端点维持 LESSON_LOCKED（取舍一致）；
- 弹窗：凭证过期 → 批量 refetch 刷新；refetch 失败 → 降级重试/下载；
- 依赖与发布：前端模式无关（单端点兜底），附件预览**可独立小步发布**；批量端点上线后可进一步降请求量。

## 6. 文档同步与实施记录

- **文档同步（已随 B3 合入）**：`docs/backend/API.md`（附件 access 双 URL、type deprecated/kind、管理端新路由）、`docs/backend/SECURITY.md`（附件访问限流现值更新）。
- 实施记录（已合入 main/dev `569bddb`）：
  1. 后端：单附件 access 双 URL + 管理端新路由 + 批量端点 `attachments[]`（关联 spec 一并实施）；
  2. 前端：`MediaPreviewDialog` + 附件卡片/正文接入（模式无关）+ `LearnerAssignmentAttachment.type` 修复；
  3. 测试与发布：契约测试、E2E（`assignment-media-lifecycle`/`assignment-attachment-preview`）通过。
