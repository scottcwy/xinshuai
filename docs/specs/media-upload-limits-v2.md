# 媒体上传大小与作业媒体配额规格 v2

> 状态：`FROZEN`（实现：`IMPLEMENTED`；2026-08-10 冻结意图并同步实现）
>
> 取代范围：本文档取代 `docs/specs/media-processing-timeout-ttl-v1.md` 的"服务端上传上限对齐"条款、`docs/specs/teacher-assignment-workflow.md` 与 `docs/specs/video-media-cos-direct-upload-v1.md` 中的媒体数量/大小条款。旧规格保留原文，冲突处以本文档为准。Worker 侧预算（下载/扫描/转码/上传/租约/磁盘）见 `docs/specs/media-worker-size-budget-v1.md` §3。

## 1. 目标

统一媒体上传大小与作业媒体配额：管理端视频上限提高到 **5 GB**、管理端与用户端图片上限提高到 **50 MB**；作业媒体改为"合计最多 **100 个**、合计 **≤1 GB**、**不设单文件上限**"；容量预算与实际 COS **500 GB** 对齐；移除已无调用方的遗留附件端点 `/api/me/attachments`。

## 2. 范围与边界

### 2.1 REQUIRED

- **管理端媒体（`/api/admin/media-assets`）**
  - `kind=image`：单文件 ≤ **50 MB**（JPEG/PNG/GIF/WebP，禁 SVG）。
  - `kind=video`：单文件 ≤ **5 GB**（MP4/WebM，COS 直传；迁移兼容流式路径同步生效）。
  - 管理端流式解析上限必须 ≥ 5 GB（实现取 6 GB 缓冲），防止业务校验前被流式层截断。
- **用户端图片（`/api/me/images`）**：单文件 ≤ **50 MB**（跟随管理端）；每人 ≤100 张、合计 ≤500 MB 保持不变。
- **作业媒体（Assignment Media，后台 Assignment Version 与学员 Submission 共用）**
  - 每版本/每次提交：图片 + 视频 + 附件 **合计 ≤100 个**、**合计 ≤1 GB**。
  - **不设单文件大小上限**；实际单文件边界由合计 1 GB 约束（视频 COS 直传授权、非视频流式解析上限均取 1 GB）。
  - 格式白名单不变：视频 MP4/WebM；图片/附件 JPEG/PNG/GIF/WebP/PDF/DOCX/XLSX/PPTX/TXT/CSV；禁 ZIP/RAR、禁 SVG。
  - 历史内容超过新限制时保持只读可访问，再次保存/提交必须满足当前限制。
- **遗留端点 `/api/me/attachments`**：已移除（2026-08-10），无新上传入口；历史 `attachments/` 存量对象由 24h 清理 service 继续软删 + 删对象。
- **容量预算**：三个 Bucket 合计 **500 GB**（业务 400 GB + 备份 100 GB）；80% 告警、90% 阻断视频上传。
- **ClamAV 扫描预算**：安全上限由 30 min 提高至 **60 min**，覆盖 5 GB 视频（2 MB/s ≈ 43 min + 120 s 余量）。
- **视频就绪轮询**：前端 `ASSIGNMENT_VIDEO_READY_TIMEOUT_MS` 由 10 min 提高至 **60 min**，覆盖大视频 Worker 扫描 + 转码。

### 2.2 非目标

- 作业图片并排由 `docs/specs/assignment-media-lifecycle-fix-v1.md` §4.4 覆盖；后台新建学员账号、官网封面问题：另行处理。
- Worker 横向扩容、CDN/缓存、监控指标：另行评审。
- 遗留附件"合计 1 GB"需求：随端点移除一并撤销。

## 3. 数据与接口

- 权威常量（实现位置）：
  - `src/modules/media/validation.ts` → `MEDIA_UPLOAD_LIMITS`（image 50 MB、video 5 GB）
  - `src/modules/media/upload-service.ts` → `parseAdminMediaUpload`（6 GB 流式缓冲）、`parseUserImageUpload`（50 MB）
  - `src/modules/assignments/policy.ts` → `ASSIGNMENT_MEDIA_MAX_COUNT = 100`、`ASSIGNMENT_MEDIA_TOTAL_BYTES = 1 GB`
  - `src/modules/media/assignment-upload.ts` → 上传时配额（合计 100 个 / 1 GB）、视频授权 `maxBytes = 1 GB`、非视频流式解析上限 1 GB
  - `src/components/editor/media-upload.ts` → 前端校验（合计 100 个 / 1 GB）、`ASSIGNMENT_VIDEO_READY_TIMEOUT_MS = 60 min`
  - `src/modules/media/capacity.ts` → `CAPACITY_LIMITS`（500 / 400 / 100 GB）
  - `src/modules/media/clamav.ts` → `MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS = 60 min`
- 行为契约与权威文档：`docs/backend/API.md`、`docs/backend/MEDIA.md`、`docs/backend/SECURITY.md`、`docs/backend/DATA_MODEL.md`、`docs/backend/ROADMAP.md` 同步更新；前端与服务端使用同一错误语义（`ASSIGNMENT_MEDIA_LIMIT` / `too-many` / `total-too-large`）。

## 4. 验收

- 管理端：>5 GB 视频被拒、>50 MB 图片被拒（服务端 + 客户端双侧断言）。
- 用户端图片：>50 MB 被拒。
- 作业媒体：第 101 个文件被拒；合计 >1 GB 被拒；单文件 800 MB 图片、600 MB 视频在合计内允许。
- 前端 `validateAssignmentUploads` 与服务端 `assertMediaLimits` / `assertAssignmentMediaQuota` 语义一致。
- ClamAV：5 GB 扫描预算 < 60 min 安全上限。
- 容量：`CAPACITY_LIMITS.totalBudgetBytes = 500 GB`，80% / 90% 阈值行为不变。
- `/api/me/attachments` 路由不存在，`attachments/` 前缀仅用于存量清理。
