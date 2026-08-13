# 作业编辑器异步视频绑定契约 v1

> 状态：`FROZEN`

- 目标：作业编辑器在正文和表格单元格中上传视频后，立即绑定媒体资产引用，并在媒体 Worker 处理完成后允许作业保存、发布和播放。
- 实现状态：COS 直传、上传会话、`video-scan` 任务和 Worker 处理链路：`IMPLEMENTED`；编辑器异步节点绑定、状态刷新和交互闭环：`PLANNED`。2026-08-13 新增增量（普通正文媒体插入去选中追加、error 项恢复语义、confirm 状态看门狗）已实现，见文末「修订（2026-08-13）」；原有「页面刷新后处理中节点仍存在并可从服务端恢复」验收项未验证，整体状态维持 `PLANNED`。

## 范围 / 边界

### 范围

- 作业编辑器的视频上传，包括普通正文位置和表格单元格。
- 浏览器到 COS 的分片直传，以及服务端 `authorize`、`confirm`、`cancel` 契约。
- `media_asset` 的 `processing`、`ready`、`failed` 状态在编辑器中的映射。
- 作业文档中的 `assetVideo` 节点绑定、刷新和保存/发布前校验。

### 非目标

- 不改变 COS STS、对象 Key、Bucket 权限或 Worker 的视频扫描规则。
- 不把视频二进制、COS URL、签名 URL 或临时凭据写入作业文档。
- 不将图片、PDF、Office 或普通附件改造成视频直传流程。
- 不在前端绕过服务端的媒体状态校验。

## 状态与数据契约

### 上传状态

```text
uploading -> processing -> ready
                      \-> failed
uploading ------------> cancelled
```

- `uploading`：浏览器正在向 COS 上传对象。
- `processing`：COS 对象已通过 `confirm` 的 HEAD 校验，服务端已创建 `media_job(kind=video-scan)`；视频尚未完成安全处理。
- `ready`：Worker 已完成源对象校验、ClamAV 扫描和 FFprobe，媒体资产可被作业系统使用。
- `failed`：Worker 或确认流程失败；媒体不得用于保存、发布或播放。
- `cancelled`：用户取消或上传会话失效；媒体引用不得继续保留。

### 文档绑定

- `confirm` 成功返回 `processing` 后，编辑器必须立即将 `assetVideo` 节点写入当前文档。
- 节点持久化字段只能包含稳定的 `assetId` 和编辑展示字段，例如 `caption`。
- 节点不得持久化源对象 Key、Bucket、永久 URL、临时签名 URL、COS 凭据或文件 Base64。
- `processing` 节点必须在页面刷新、编辑器重新挂载和表格结构重新渲染后保持存在。

### 状态刷新

- 编辑器必须能根据节点 `assetId` 重新读取媒体状态。
- Worker 将资产置为 `ready` 后，编辑器应停止显示处理中状态并允许预览/播放。
- Worker 将资产置为 `failed` 后，编辑器应显示失败状态，并阻止保存和发布，直到移除或重新上传。
- 页面刷新不应依赖本地 `File` 或 Blob 预览才能恢复状态。

## 保存与发布约束

- 前端可以在 `processing` 状态下继续编辑其他内容，但必须阻止保存和发布提交，或明确返回媒体处理中错误。
- 后端保存、发布和提交接口必须以 `media_asset.status === 'ready'` 为最终判断，不信任前端状态。
- 发现 `processing` 或 `failed` 的作业视频引用时，服务端返回既有 `ASSIGNMENT_MEDIA_NOT_READY` 契约。
- 作业保存失败时，不得删除仍被文档引用的媒体资产或 COS 源对象。

## 表格行为

- 在表格单元格中选择视频时，上传、绑定、状态展示和移除行为与正文视频一致。
- 插入位置恢复失败时，不得上传后静默丢弃媒体引用；必须向用户报告失败，并保留可清理的上传状态。
- 多个单元格或多个视频并行上传时，每个节点必须绑定唯一且匹配的 `assetId`，不得串用上传结果。

## 验收

- [ ] 正文位置上传视频后，立即出现绑定了 `assetId` 的处理中视频节点。
- [ ] 表格单元格上传视频后，立即出现绑定了 `assetId` 的处理中视频节点。
- [ ] Worker 完成 `video-scan` 后，节点状态变为可播放，且作业可以保存和发布。
- [ ] 页面刷新后，处理中节点仍存在，并能从服务端恢复状态。
- [ ] Worker 失败后，作业不能保存或发布，并显示可理解的失败状态。
- [ ] 取消或移除处理中视频后，文档不再引用该资产，且沿用现有媒体清理策略。
- [ ] 两个以上视频同时上传时，节点和媒体资产一一对应。
- [ ] 图片、附件和已有非视频上传行为不回归。

## 修订（2026-08-13）

依据 `docs/specs/learner-side-stability-fixes-v1.md`（R1/R2）追加以下增量，均已实现：

- **普通正文多媒体插入不静默替换（R1）**：上传（图片/视频/附件）完成并绑定节点后，编辑器将选区移到新节点之后（`deselectMediaNode`）；若保存的选区落在媒体节点上，插入位置改为节点之后（`mediaAppendPosition`），不再走「替换选中节点」路径。上传列表增加标注「仅正文中引用的媒体会随作业提交」。
- **error 项恢复语义（R2-b）**：error 项（有 `assetId`）可尝试「取消处理」（复用 cancel-processing，结果以服务端资产状态为准），取消成功后解除失败态；`removeUpload` 删除遇 `MEDIA_ASSET_BUSY` 时给出可操作提示「媒体正在处理中，请先取消后再移除」。
- **confirm 状态看门狗（R2-c）**：新增 `UPLOAD_CONFIRM_WATCHDOG_MS = 60s`，作为请求级 30s 超时之上的状态级兜底；`processing → ready` 仍由 `ASSIGNMENT_VIDEO_READY_TIMEOUT_MS = 60 min` 轮询负责。
- 边界：confirm 响应未进入 `processing` 时客户端拿不到 `assetId`，该 error 项仅提供「移除」（本地解除提交锁定），服务端残留资产由既有 pending TTL 清理（`teacher-assignment-workflow.md` §14）。

## 权威实现位置

- 上传状态与 COS 客户端：`src/components/editor/media-upload.ts`、`src/lib/cos-client.ts`
- 编辑器媒体节点与插入位置：`src/components/editor/assignment-editor.tsx`
- 直传会话与任务创建：`src/modules/media/direct-upload.ts`、`src/modules/media/assignment-upload.ts`
- Worker 扫描与状态转移：`src/modules/media/worker.ts`、`src/modules/media/service.ts`
- 作业保存/发布媒体就绪校验：`src/modules/assignments/policy.ts`、`src/modules/assignments/service.ts`
