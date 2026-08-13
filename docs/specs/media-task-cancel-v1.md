# 媒体处理中任务取消规格 v1

> 状态：`FROZEN`（实现：`IMPLEMENTED`；2026-08-10 冻结意图，2026-08-13 核对实现现状后同步——管理端/作业端取消接口、Worker 租约中止、前端取消入口均已存在并经 `learner-side-stability-fixes-v1.md` R2 增量验证）
>
> 关联规格：`docs/specs/media-worker-size-budget-v1.md`（单任务最长 4h）、`docs/specs/video-media-cos-direct-upload-v1.md`（上传会话与 Worker 任务）、`docs/specs/media-upload-limits-v2.md`（管理端视频 ≤5GB、作业媒体 100 个/1GB）。

## 1. 背景与目标

媒体转码可能非常久（单任务最长 4h，自动尝试最多 4 次）。当前**没有取消"处理中（confirm 之后、Worker 扫描/转码中）"任务的入口**：

- 现有 cancel 接口只接受 `sessionId`，仅取消**上传阶段**（pending 会话）；confirm 后会话为 `completed`，cancel 被拒绝。
- `deleteMediaAsset` 对 `status = processing` 或存在 active job 的资产抛 `MEDIA_ASSET_BUSY`，删除按钮无效。
- Worker 侧中止任务仅靠 SIGTERM/SIGINT 或租约丢失，且中止后任务回到 `pending` 自动重试，不是用户主动取消。

目标：管理端与作业端都能**主动取消处理中的媒体任务**，前端实时看到状态变化；取消后**不自动重试**。

## 2. REQUIRED

### 2.1 服务端取消接口

- **管理端**：`POST /api/admin/media-assets/{assetId}/cancel-processing`，权限 `media.write`。
- **作业端**：`POST /api/me/assignments/{assignmentId}/media/{assetId}/cancel-processing`，仅本人。
- 入参：`{ reason?: string }`（可选，写入审计与错误信息）。
- 行为（数据库事务内）：
  1. 资产必须存在且 `status = processing`、`deletedAt = null`；否则返回稳定错误（`NOT_FOUND` / `MEDIA_STATE_CONFLICT`）。
  2. 将 `mediaJob`（`pending` 或 `running`）置终态 `failed`，`errorCode = MEDIA_JOB_CANCELLED`，清空 `leaseOwner`/`leaseExpiresAt`/`nextAttemptAt`，写 `finishedAt`。**不得进入自动重试**（区别于 `MEDIA_WORKER_TIMEOUT` 的立即重试语义）。
  3. 将 `mediaAsset` 置 `failed`，`errorCode = MEDIA_JOB_CANCELLED`，`errorMessage = reason`，`manifestKey = null`。
  4. 写审计日志 `media.video.cancel_processing`。
- 对象清理：复用 `deleteMediaAssetStorage` 删除 COS 源对象与已上传 HLS 对象；清理失败进入既有 `systemAlert` 补偿路径（与删除资产同语义）。
- 幂等：资产已是 `failed + MEDIA_JOB_CANCELLED` 时重复取消返回成功（幂等）；已是 `ready` 或其他终态返回 `MEDIA_STATE_CONFLICT`。
- 状态复用：**不新增 `cancelled` 状态枚举**（KISS），复用 `failed` 终态 + `errorCode = MEDIA_JOB_CANCELLED` 区分，前端按 errorCode 显示"已取消"。

### 2.2 Worker 中止机制（复用现有租约心跳）

- 取消接口将 job 置终态并清空租约后，Worker 在途任务的下一次 `renewMediaJobLease`（每 30s）因 job 状态非 `running` 失败 → `taskController.abort()` → 本地 ffmpeg 被杀（SIGKILL）→ `workDir` 清理 → `failMediaJob` 因租约/状态冲突不覆盖取消结果。
- 因此在途 Worker **最长 30s 内**停止本地转码进程。
- 已上传的 HLS 对象由取消接口的 `deleteMediaAssetStorage` 删除；Worker 侧 `cleanupUploadedHlsObjects` 只清理自己 generation，与取消接口删除幂等（对象已删除时忽略）。

### 2.3 前端

- **管理端列表**（`src/routes/admin/media.tsx`）：
  - `status = processing` 且当前用户有 `media.write` 时，操作列显示"取消处理"按钮（确认对话框，注明"将停止转码并删除源文件"）。
  - 成功后 `invalidate` 列表，`toast` 显示"已取消"；资产状态实时刷新为 `failed`（错误信息展示"已取消"）。
- **作业编辑器**（`src/components/editor/media-upload.ts`）：
  - 视频 confirm 后进入 `processing` 的上传项显示"取消"按钮，调用作业端取消接口。
  - `waitForAssignmentVideoReady` 轮询遇到 `failed + MEDIA_JOB_CANCELLED` 立即停止，上传项显示"已取消"。
- 实时性：管理端沿用现有列表刷新（query invalidation / 重新拉取）；不引入 WebSocket。

## 3. 边界与竞态

- **取消 vs Worker 完成**：以数据库事务为准，先到者胜。Worker 已 `completeMediaJob`（job `succeeded`、asset `ready`）后调用取消返回 `MEDIA_STATE_CONFLICT`，不产生半成品状态。
- **取消 vs 删除**：取消后资产为 `failed`，随后可被 `deleteMediaAsset` 正常删除（不再 `MEDIA_ASSET_BUSY`）。
- **取消 vs 上传阶段**：上传会话（`sessionId`）仍走现有 cancel 接口；本规格只覆盖 confirm 之后的 `processing` 任务。
- **重试语义**：`MEDIA_JOB_CANCELLED` 不得被自动重试领取；`claimNextMediaJob` 只查 `pending/running`，终态自然不再领取。

## 4. 数据与接口

- 权威常量：无新增；复用 `MEDIA_JOB_STATUSES`、`MEDIA_ASSET_STATUSES`（终态 `failed`）。
- 稳定错误码：`NOT_FOUND`、`MEDIA_STATE_CONFLICT`、`FORBIDDEN`（沿用现有错误语义）。
- 行为契约同步：`docs/backend/API.md`、`docs/backend/MEDIA.md`。

## 5. 验收

- 管理端取消 `processing` 视频：job 置 `failed(MEDIA_JOB_CANCELLED)`、asset 置 `failed(MEDIA_JOB_CANCELLED)`、源对象与已传 HLS 对象删除、在途 Worker 30s 内停止、列表实时显示"已取消"。
- 作业端取消同理；轮询在取消后立即停止并显示"已取消"。
- `ready` 资产调用取消返回 `MEDIA_STATE_CONFLICT`；重复取消返回幂等成功；取消后不进入自动重试。
- 契约测试：管理端/作业端取消接口、Worker 租约中止（模拟 `renewMediaJobLease` 失败触发 abort）、幂等与竞态用例。
- `pnpm check` 与 `pnpm verify` 通过。
