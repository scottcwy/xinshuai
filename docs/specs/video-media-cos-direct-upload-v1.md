# 视频媒体 COS 直传、安全处理与课程播放规格 v1.1

> 状态：`FROZEN`（上传、处理、课程引用与播放契约已冻结；实现状态：`PLANNED`）
>
> 本文件是本次视频上传改造的唯一实施规格。后续开发会话必须按本文件实现，不得自行创建第二套视频上传协议。实现完成后，本文件与 `docs/backend/API.md`、`docs/backend/MEDIA.md`、相关 ADR 和代码必须保持同构。

## 1. 目标

将作业编辑器视频和管理后台视频统一改为浏览器到腾讯云 COS 的分片直传。应用服务器只负责授权、会话、对象确认和任务调度，不接收视频二进制；视频在进入 `ready` 前必须经过 Worker 的安全检查和必要的视频处理。

## 2. 范围与边界

### 2.1 REQUIRED

- 作业视频全部写入腾讯 COS 私有业务 Bucket。
- 管理后台视频全部写入同一个私有业务 Bucket。
- 浏览器使用短期 COS STS 临时凭据进行 Multipart Upload。
- 服务端生成并绑定 Object Key，客户端不能指定 Bucket、Key 或权限。
- `authorize`、`confirm`、`cancel`、过期清理和状态转移必须幂等、可审计、可鉴权。
- `confirm` 必须服务端 HEAD COS 对象，校验存在、大小和 Content-Type。
- 所有视频在 `ready` 前必须由 Media Worker 完成安全扫描；需要播放处理的视频还必须完成 FFprobe/FFmpeg/HLS 校验。
- 新镜像必须支持向后兼容迁移、健康检查、灰度验证和回滚到旧镜像。

### 2.2 非目标

- 本规格不改图片和普通附件的既有 multipart 上传链路。
- 本规格不引入 DRM、多码率、自适应码率、实时转码或多节点媒体集群。
- 本规格不把 COS 变成公开 Bucket；私有媒体仍通过现有播放授权和短期签名 URL 读取。
- 本规格不在生产服务器容器内手工修改业务代码；业务变更必须构建成新镜像发布。

## 3. 现状问题与决策

生产测试中，约 68.7 MB 视频经过管理后台 multipart 链路时，Caddy 等待约 300 秒后返回 HTTP 408，请求体未完整到达应用。历史完整大文件请求还触发 ClamAV `INSTREAM: Size limit reached`，应用出现 `write EPIPE` 并产生 502/503。

因此，调大 Caddy 超时或 ClamAV 流式上限只能作为过渡措施，不能作为最终方案。最终方案是视频绕过应用服务器，直接进入 COS；Worker 从 COS 下载到本地临时文件后执行扫描和处理。

## 4. 存储与 Object Key

### 4.1 Bucket 一致性

生产必须满足：

```text
COS_BUCKET        == R2_PRIVATE_BUCKET
COS_REGION        == R2_PRIVATE_REGION
COS_REGION        == COS endpoint 的实际地域
```

私有业务 Bucket 保存课程源视频、作业视频、HLS 产物和私有附件。备份 Bucket 使用独立凭据，业务 app/worker 凭据不得访问备份 Bucket。

### 4.2 Key 格式

作业视频新上传：

```text
assignment-media/{actorId}/{assetId}/original.{ext}
```

管理后台视频新上传：

```text
media/source/{assetId}/original.{ext}
```

Worker HLS 产物：

```text
media/hls/{assetId}/job-{jobId}/attempt-{attempt}/index.m3u8
media/hls/{assetId}/job-{jobId}/attempt-{attempt}/segment-00000.ts
```

Key 必须由服务端使用 UUID、固定前缀和服务端确定的扩展名生成。必须拒绝路径穿越、反斜杠、用户自定义前缀和跨 Bucket 操作。

## 5. 端到端流程

```text
浏览器
  -> 应用 authorize（小 JSON）
  -> COS Multipart Upload（视频字节只经过浏览器和 COS）
  -> 应用 confirm（小 JSON）
  -> 服务端 HEAD 校验
  -> media_asset=processing，创建 media_job=pending
  -> Worker 下载 COS 源对象
  -> ClamAV 本地文件扫描
  -> FFprobe
  -> 作业视频安全完成，或管理视频转码为 HLS
  -> Worker 校验产物并更新 ready
```

应用服务器禁止为新视频路径解析视频 multipart 文件、将视频落盘或向 COS 转发视频流。

## 6. 数据模型与状态机

### 6.1 `media_upload_session`

优先复用现有表，不新增平行会话表。字段语义：

```text
actorId             创建会话的用户
kind                video
assetId             对应 media_asset
bucketClass         private-business
sourceKey           服务端生成的 COS Key
originalName        原始文件名
mimeType            规范化 MIME
declaredSizeBytes   客户端声明大小，confirm 时与 HEAD 比较
status              pending/completed/cancelled/failed/expired
scopeType           assignment 或 admin-media
scopeId             业务作用域 ID；后台会话使用 assetId
expiresAt           会话有效期
uploadId            可用于记录 Multipart Upload ID，若 SDK/实现能够取得
```

只有当前 actor 或具备明确媒体管理权限的管理员可以 confirm/cancel；不能仅凭 assetId 授权。

### 6.2 `media_asset`

授权后创建：

```text
kind          video
bucketClass   private-business
sourceKey     服务端生成的源对象 Key
status        processing
manifestKey   null，直到 HLS 完整验证
```

confirm 成功只代表 COS 源对象完整，不代表视频可用。资产必须等待 Worker 处理后才可变为 `ready`。

### 6.3 `media_job`

后台课程/媒体库视频使用现有 `transcode` 任务。作业视频如果不需要 HLS，使用统一的 `video-scan` 任务；如果现有代码无法支持该 kind，应扩展任务类型，不得让作业视频绕过扫描。

任务领取使用现有 PostgreSQL 租约、重试和 Worker 心跳机制。租约丢失的 Worker 只能清理自己的 HLS generation，不得覆盖或删除接管任务的产物。

## 7. API 契约

### 7.1 作业视频 authorize

```http
POST /api/.../media/video/authorize
```

请求：

```json
{
  "filename": "demo.mp4",
  "mimeType": "video/mp4",
  "sizeBytes": 68731213
}
```

服务端校验作业归属、课程作用域、MIME、扩展名、单文件大小和作业配额，然后签发 STS，再创建持久化会话和资产。

### 7.2 管理后台视频 authorize

```http
POST /api/admin/media-assets/video/authorize
```

请求：

```json
{
  "filename": "demo.mp4",
  "mimeType": "video/mp4",
  "sizeBytes": 68731213,
  "title": "测试视频",
  "idempotencyKey": "uuid"
}
```

接口要求 `media.write`，使用服务端生成的 `assetId` 和 `media/source/...` Key。视频大小上限沿用管理媒体当前规则（`docs/specs/media-upload-limits-v2.md`：管理端 5 GB；作业媒体合计 ≤1 GB、不设单文件上限）。

### 7.3 authorize 响应

```json
{
  "sessionId": "uuid",
  "assetId": "uuid",
  "key": "media/source/asset-id/original.mp4",
  "bucket": "bucket-appid",
  "region": "ap-nanjing",
  "credentials": {
    "tmpSecretId": "...",
    "tmpSecretKey": "...",
    "token": "..."
  },
  "expiresAt": "2026-08-07T12:00:00.000Z"
}
```

长期 SecretId/SecretKey 永远不出现在响应中、浏览器代码中、日志中或测试报告中。

### 7.4 confirm

```http
POST /api/.../media/video/confirm
POST /api/admin/media-assets/video/confirm
```

请求：

```json
{
  "sessionId": "uuid"
}
```

服务端根据数据库中的 `sourceKey` 执行 HEAD，禁止使用客户端提交的 Key。成功后：

```text
session.status = completed
asset.status   = processing
job.status     = pending
```

重复 confirm 必须返回同一资产和任务结果，不得重复创建任务。

### 7.5 cancel

```http
POST /api/.../media/video/cancel
POST /api/admin/media-assets/video/cancel
```

请求：

```json
{
  "sessionId": "uuid",
  "reason": "用户取消"
}
```

服务端更新会话状态，并尽力 Abort 未完成 Multipart Upload、删除未确认对象和清理预留资产。对象清理失败不能导致数据库状态回滚，也必须产生可观测日志或告警。

## 8. 错误契约

至少保持以下稳定错误码：

```text
COS_STS_UNAVAILABLE
COS_UPLOAD_FORBIDDEN
ASSIGNMENT_MEDIA_INVALID
ASSIGNMENT_MEDIA_LIMIT
MEDIA_UPLOAD_SESSION_INVALID
MEDIA_UPLOAD_SESSION_EXPIRED
MEDIA_UPLOAD_CONFIRM_MISMATCH
MEDIA_STORAGE_UNAVAILABLE
MEDIA_SCAN_UNAVAILABLE
MEDIA_INFECTED
MEDIA_FFPROBE_UNAVAILABLE
MEDIA_VIDEO_STREAM_MISSING
MEDIA_DISK_SPACE_UNAVAILABLE
MEDIA_UPLOAD_BUSY
IDEMPOTENCY_CONFLICT
FORBIDDEN
```

ClamAV `EPIPE`、连接关闭和流大小限制不能以未处理异常形式暴露为 502。应转换为明确的扫描错误，并将资产置为失败或任务进入可重试状态。

## 9. COS STS 与权限

生产环境变量：

```env
COS_BUCKET=<与 R2_PRIVATE_BUCKET 相同>
COS_REGION=ap-nanjing
COS_SECRET_ID=<服务端专用 SecretId>
COS_SECRET_KEY=<服务端专用 SecretKey>
COS_STS_ENDPOINT=sts.tencentcloudapi.com
```

应用私有存储配置：

```env
R2_PRIVATE_BUCKET=<同一个 COS Bucket>
R2_PRIVATE_ENDPOINT=https://cos.ap-nanjing.myqcloud.com
R2_PRIVATE_REGION=ap-nanjing
R2_PRIVATE_ACCESS_KEY=<应用侧 S3/COS Access Key>
R2_PRIVATE_SECRET_KEY=<应用侧 S3/COS Secret Key>
```

服务端长期身份至少需要调用 STS `GetFederationToken` 的 CAM 权限。浏览器临时身份只允许：

```text
cos:PutObject
cos:InitiateMultipartUpload
cos:ListMultipartUploads
cos:ListParts
cos:UploadPart
cos:CompleteMultipartUpload
cos:AbortMultipartUpload
```

临时策略资源必须绑定单个 Bucket 和单个 Object Key，不得授予整个 Bucket 或 backup Bucket 的访问权。应用私有存储凭据与 STS 签发凭据分离。

## 10. COS CORS

生产 COS Bucket 必须允许精确来源：

```text
https://sseeaai.com
```

若管理后台使用独立域名，必须额外显式加入该域名。允许方法：

```text
GET, HEAD, POST, PUT, DELETE, OPTIONS
```

允许请求头至少覆盖 SDK 实际使用的：

```text
Content-Type
Content-Length
Origin
Authorization
X-Cos-*
X-Amz-*
```

至少暴露：

```text
ETag
x-cos-request-id
```

生产禁止以 `*` 作为带临时凭据请求的 Allow-Origin。

## 11. Worker 安全与处理

Worker 不使用大文件 `INSTREAM` 扫描。它从 COS 下载到受容量限制的临时目录，使用本地文件扫描接口，并在结束时清理文件。

处理顺序：

```text
HEAD 源对象
-> 下载
-> ClamAV
-> FFprobe
-> 必要时 FFmpeg
-> 上传独立 HLS generation
-> 验证 manifest 和全部分片
-> 更新数据库状态
```

作业视频不需要转码时，Worker 至少执行 ClamAV 和 FFprobe，并在成功后将资产更新为 `ready`。管理媒体视频继续执行现有单码率 HLS 处理。

临时目录、任务租约、最大任务时长和自动重试沿用现有媒体 Worker 机制；新代码不得把大文件读入 Node 内存。

### 11.1 可恢复性与故障边界

每个 COS `PUT`、`GET`、`HEAD` 和 `DELETE` 请求都必须有单请求超时。网络异常、连接重置、DNS/TLS 暂时失败和 5xx 允许有限次数指数退避重试；403、404、签名错误、对象大小不匹配和内容校验失败必须立即按确定性错误处理。底层错误必须保留安全摘要（阶段、HTTP 状态或系统错误码），不能统一丢失为环境错误。

HLS 远端确认失败与补偿删除失败必须分别记录。补偿删除失败不得回滚已提交的数据库状态，也不得导致 Worker 进程退出；应记录告警并交给可重复执行的清理任务处理。单个媒体任务的异常不得结束 Worker 消费循环，Worker 必须继续发送 heartbeat 并领取其他可处理任务。

Worker 进程必须由进程托管器运行，异常退出后自动拉起。健康检查必须同时证明进程存活和 heartbeat 在阈值内更新；仅检查 PID 存在不算媒体 Worker 健康。任务总超时、租约丢失和接管时必须停止本地子进程并清理当前 generation，不能删除其他 Worker 已接管的产物。

### 11.2 状态完成条件

Worker 只有在同一事务中同时满足以下条件时才可完成任务：

```text
ClamAV 返回 clean/OK
FFprobe 通过视频流、时长、分辨率和格式策略
transcode 任务的 manifest 存在且解析有效
manifest 引用的每个分片均可从 private-business Bucket 确认
源对象仍存在且未被删除
```

作业视频的 `video-scan` 成功时 `manifest_key` 保持 null；管理视频的 `transcode` 成功时 `manifest_key` 必须非空。任何完成条件不满足，资产都不得变为 `ready`。

## 12. 课程引用与学习播放

`media_asset` 变为 `ready` 后，课程或作业内容只能通过现有业务关联记录引用 `assetId`，不能直接保存客户端提交的 COS Key。关联写入必须校验：

```text
asset.status = ready
asset.kind = video
asset.deletedAt is null
关联所属课程/作业与当前操作作用域一致
```

`processing`、`failed`、已删除或不属于当前作用域的资产不得被发布为课程可播放媒体。课程草稿可以保存 `assetId` 引用，但发布/上架校验必须拒绝非 `ready` 视频，并返回稳定的业务错误。

学习界面播放流程：

```text
学习页面读取已发布课程内容
  -> 应用检查课程访问权限和 asset.status=ready
  -> 播放授权服务按 assetId 生成短期私有读取授权
  -> transcode 视频返回 manifest 的短期播放 URL
  -> HLS 播放器加载 manifest 和分片
  -> 播放进度按课程/作业/assetId 记录
```

播放接口必须按 `assetId` 在服务端解析 manifest，禁止接受任意 COS Key 或任意 Bucket。签名 URL 必须有过期时间、作用域绑定和最小权限；播放授权失败、资产未 ready、manifest 缺失或分片缺失不得泄露 COS 凭据或内部 Key。`video-scan` 作业视频只有在产品已有原始视频播放约定并通过同样的权限校验后才能播放；若学习播放要求 HLS，则该视频必须使用 `transcode` 任务而不能以 `video-scan` 代替。

课程播放验收必须覆盖：未登录、无课程权限、草稿课程、processing/failed 资产、ready 资产、manifest 缺失、分片缺失、签名过期和正常 HLS 播放。

## 13. 兼容发布与回滚

发布必须采用 expand-contract：

1. 先发布向后兼容的数据库结构。
2. 旧镜像在新结构上仍能启动。
3. 发布包含新 API、前端和 Worker 的新镜像。
4. app 与 worker 使用固定镜像 digest，而不是浮动 tag。
5. 新路径先通过小文件和单个测试账号验证。
6. 验证完成后再将后台视频入口切换到直传协议。
7. 旧 multipart 视频入口在迁移期间保留兼容响应，稳定后再禁用。

回滚时可以切回旧 app/worker 镜像，不得删除数据库列、重置数据库或批量删除 COS 对象。未完成的直传会话通过过期清理处理；已存在的 COS 源对象必须保留，除非由明确的清理任务按资产状态处理。

生产环境变量应通过服务器 secret/env 注入，不提交 Git，不写入镜像层，不在日志中打印。

## 14. 实现分区

实现可以由三个并行开发单元完成，但必须共同遵守本文件：

### 后端直传单元

负责 COS STS、通用直传服务、作业和后台 authorize/confirm/cancel、会话状态、幂等和后端测试。

### 管理后台前端单元

负责管理后台视频的 authorize、COS 分片上传、进度、取消、重试、confirm 和 processing 状态展示。不得修改后端契约。

### Media Worker 单元

负责 COS 下载、ClamAV 本地扫描、FFprobe、后台视频转码、作业视频扫描、任务重试和临时文件清理。不得修改 API 契约。

三个单元不得同时修改同一个文件。公共契约发生变化时，必须先更新本 SPEC，并暂停依赖该契约的实现。

## 15. 验收标准

### 功能

- 作业视频可以 authorize、分片直传 COS、confirm，并最终进入 `ready`。
- 管理后台视频可以 authorize、分片直传 COS、confirm、异步处理，并最终进入 `ready`。
- 应用 access log 中不存在视频 multipart 请求体。
- COS 对象位于预期私有 Bucket 和 Key 前缀。
- 视频处理失败时资产不会成为 `ready`。
- 取消、过期、断网、STS 过期和重复请求均可恢复或安全结束。
- 课程只能发布 `ready` 视频，学习界面只能播放已发布且有权限的资产。
- 从 authorize、COS 直传、confirm、Worker 处理、课程引用到学习界面播放的完整链路可用。

### 安全

- 浏览器只获得单对象、短期 STS。
- 浏览器无法访问其他用户对象、整个 Bucket 或 backup Bucket。
- 未 confirm 对象不会进入媒体列表的可用状态。
- 视频经过 ClamAV 和 FFprobe 后才能成为 ready。
- 生产日志不包含长期密钥、临时密钥、COS token、Cookie 或签名 URL。

### 生产

- 新镜像启动时能发现缺少或不一致的 COS 配置。
- app、worker、COS、CORS 和数据库迁移均可独立验证。
- 新镜像发布失败时可以切回旧镜像 digest。
- Caddy 不再需要承载大视频请求；旧链路临时保留时也不能成为新前端默认路径。
- 使用测试视频 `/Users/macbookpro/Desktop/d520006e76c6428570530a85a77c6979.mp4` 完成从上传到播放或下载的完整验证。
- 模拟单个 COS 请求超时、5xx、ClamAV 不可用、FFprobe 失败、FFmpeg 失败、Worker 崩溃和 lease 过期时，任务能按契约重试或失败，且 Worker 能继续消费后续任务。
- Worker 健康检查能发现 heartbeat 停止或消费循环失效，进程托管器能自动拉起。
- 端到端验收必须同时核对数据库状态、COS manifest/分片、播放授权响应和学习页面实际播放结果。

## 16. 文档同步要求

本 SPEC 冻结后，代码实现完成的同一变更必须同步：

- `docs/backend/API.md`
- `docs/backend/MEDIA.md`
- `docs/backend/DEPLOYMENT.md`
- `docs/backend/SECURITY.md`（若权限或日志语义变化）
- `docs/backend/adr/0011-assignment-media-cos-direct-upload.md`（旧作业媒体决策与本规格冲突的部分）

实现状态应按 `PLANNED -> IMPLEMENTED -> VERIFIED` 更新。任何未实现的条目不得提前标记为 `VERIFIED`。
