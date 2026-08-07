# 作业视频富文本挂载与下载规格 v1

> 状态：`FROZEN`（实现：`IMPLEMENTED`）
>
> 关联规格：`docs/specs/video-media-cos-direct-upload-v1.md`（authorize → COS 直传 → confirm → Worker 处理）。
> 本规格只约束作业富文本编辑器内视频的挂载、展示与下载行为，不重复上传/处理链路契约。

## 1. 目标

作业富文本中插入的视频（`assignment-media` / `video-scan`）能够可靠挂载到文档任意位置（含表格单元格），显示首帧且不自动播放；学生拿到作业后可以点击视频下载原始文件。

## 2. 范围与边界

### 2.1 REQUIRED

- 作业视频 `confirm` 返回 `processing` 后，编辑器必须轮询资产状态，直到 `ready` 才把 `assetVideo` 节点插入文档；`failed`、超时或用户取消必须给出明确状态，失败可重试。
- 插入位置遵循编辑器当前选区：光标在表格单元格内时，视频节点落在该单元格内，保存/刷新后仍存在。
- `assetVideo` 节点渲染视频首帧（浏览器 `preload="metadata"`），不自动播放，不提供播放控件。
- 学生端（只读视图）点击视频 → 下载原始视频（`access` 路由 `disposition=download`）；上传者/教师在编辑器中点击 → 同样触发下载。
- 资产上传者（作业媒体 `ownerUserId`、管理媒体 `createdBy`）在资产 `ready` 后即可访问自己的原始视频（inline/download），不要求先保存作业版本；非所有者仍按"已发布版本引用 / 本人提交引用"放行。
- 新增学习端与课程端的作业媒体状态查询接口（`GET .../media/{assetId}/status`），供轮询使用，均带作用域校验。

### 2.2 非目标

- 不做作业视频的 HLS 转码与在线播放（作业视频维持 `video-scan`，遵循 video-media-cos-direct-upload-v1 §12 的原始视频播放约定）。
- 不生成海报缩略图文件；首帧由浏览器渲染。
- 不改视频大小/数量限制，不改课程/管理媒体 transcode 链路。

## 3. 数据与接口

- 上传/确认/取消/访问：沿用 `video-media-cos-direct-upload-v1` 与现有 `media/video/*`、`media/{assetId}/access` 路由，签名 URL 10 分钟 TTL、单对象、作用域校验。
- 新增状态查询（返回 `{ asset: { id, status, errorCode, errorMessage, mimeType } }`）：
  - `GET /api/me/assignments/{assignmentId}/media/{assetId}/status`
  - `GET /api/admin/courses/{courseId}/assignments/{assignmentId}/media/{assetId}/status`
- 访问放行：`assignment-access` 服务在原有"已发布版本引用 / 本人提交引用"之外，增加"媒体所有者"放行（作业媒体按 `ownerUserId`，管理媒体按 `createdBy`）。

## 4. 验收

- 上传小视频 → 编辑器显示"处理中" → Worker 完成后 `assetVideo` 节点自动插入；光标在表格单元格内时节点落在该单元格，保存/刷新后仍在。
- 节点显示首帧、不自动播放、无播放控件。
- 学生端只读视图点击视频可下载原始 mp4（签名 URL、10 分钟 TTL、作用域校验）；未授权用户得到稳定错误。
- 资产处理失败 → 上传项显示错误码并可重试；上传中取消 → 不插入。
- 测试：`assignment-video-ready-polling` 覆盖轮询到 ready / failed / 取消；`assignment-workflow-admin-ui-contract` 覆盖状态路由与所有者放行的静态契约。
