# ADR 0011：作业媒体采用 COS 分片直传 + Node 非视频上传双通道

- 状态：`ACCEPTED`
- 日期：2026-08-03
- 关联规格：`docs/specs/video-media-cos-direct-upload-v1.md`（FROZEN §4/§5/§6/§7/§9/§14）

## 背景

旧实现把作业视频经 Node 流式上传并进入转码队列，容易受反向代理超时和 ClamAV
大流限制影响。新冻结规格要求：视频不得经过 Node 文件流，必须浏览器直传 COS；
图片/PDF/附件继续 Node 流式上传；作业视频 confirm 后先进入安全扫描任务，不能直接 ready。

## 决策

1. 视频采用腾讯 COS 官方 SDK 浏览器分片直传：
   - 服务端 `POST …/media/video/authorize` 先校验 COS 配置，生成确定性 Key `assignment-media/{userId}/{assetId}/original.{ext}`，并用 TC3-HMAC-SHA256 调用
     STS `GetFederationToken` 签发只绑定该 Bucket + 该 Key 的临时凭据（默认 2 小时）；只有 STS 成功后才创建 `media_upload_session(pending)` + `media_asset(processing)`。授权时断言 `COS_BUCKET === R2_PRIVATE_BUCKET`，二者必须指向同一私有 Bucket（R2*PRIVATE*\* 是既有 S3 兼容命名，实际指向 COS）；配置缺失或 STS 失败返回可恢复错误，不留下预留状态。
   - 浏览器 `cos-js-sdk-v5` 分片上传（8 MB 分片、并发 3，SDK 按需刷新凭据）。
   - `POST …/media/video/confirm` 对数据库中的 `sourceKey` 执行 HEAD（S3 兼容签名），核对存在、大小、Content-Type 后写入 `media_upload_session(completed)`、保持 `media_asset(processing)` 并创建唯一 `media_job(kind=video-scan,status=pending)`；重复 confirm 返回同一任务，不得重复创建。
   - `POST …/media/video/cancel` 终止会话并软删除预留资产；作业和后台三组 authorize/confirm/cancel 均复用同一 direct-upload service。
   - Node 不接收视频字节、不保存视频临时文件。
2. 非视频（图片/PDF/DOCX/XLSX/PPTX/TXT/CSV）继续 Node 流式上传，复用现有 multipart/ClamAV/真实 MIME 校验，
   但限制与 Key 改为作业媒体语义，并创建 `media_upload_session(completed)` 记录作用域额度。
3. 复用现有 `media_upload_session` 表承载可审计、可过期、可确认的直传会话状态（不新增平行会话表，也不把瞬时状态塞入 Tiptap 文档）。管理后台会话固定使用 `scope_type=admin-media, scope_id=assetId`。
4. 保存/发布/提交时服务端从 `contentDoc` 提取资产引用并强制数量/大小/类型/归属/状态/课程权限；
   客户端附件列表不是安全真源。

## 后果

- 优点：500 MB 视频不再占用 Node 内存/磁盘/带宽；COS 未完成分片由生命周期规则清理；临时凭据最小权限。
- 代价：生产需要部署负责人配置 COS Bucket、STS 角色/密钥与 CORS、未完成分片生命周期规则；
  作业视频需要 Worker 执行 `video-scan`，管理视频继续执行 `transcode`，两者都不能在 confirm 时直接 ready。
- 不改变：管理媒体库课程视频的既有 Node 转码/HLS 链路继续保留；本 ADR 只约束作业媒体。
