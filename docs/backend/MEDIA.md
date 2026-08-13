# 媒体处理

## 当前实现状态

- `media_asset/media_job` 三方言 Schema、状态转移策略、三 Bucket 确定性 Key policy、上传大小/MIME 边界、ClamAV/FFprobe 适配接口和临时文件清理已实现并有 backend 契约测试。
- 入口元数据字段、`media_upload_request` 幂等记录、PostgreSQL 上传槽位租约、Worker 心跳和容量快照表已实现并通过迁移/契约检查；附件 Key 已固定为 `attachments/{userId}/{assetId}/original.{ext}`。
- 媒体 service 会校验 `source_key` 与 `bucket_class` 的命名空间一致；任务进入 `running` 必须持有未过期租约，离开 `running` 必须清理租约，自动重试最多三次（共 4 次尝试），失败重试按 30s/2min/5min 指数退避，由 `media_job.next_attempt_at` 门控领取。
- 课程转码视频的 source Key 保持确定性；每次 Worker 尝试使用 `media/hls/{assetId}/job-{jobId}/attempt-{attempt}/...` 隔离产物，旧 Worker 只能补偿清理自己的 generation。Worker GET 远端 manifest，并 HEAD 确认 source、manifest 和其引用的全部分片后才进入 `ready`；检查失败保留资产错误原因和 `media_job` 历史，不写入 `ready`。读取仍兼容历史 `media/hls/{assetId}/index.m3u8`。
- 管理图片、视频直传授权和学员附件上传，以及独立 Media Worker、媒体管理、HLS 播放授权和附件下载授权已为 `FROZEN / IMPLEMENTED`，但仍需在配置真实对象存储、ClamAV 和 FFmpeg 的联调环境执行 HTTP/Worker Smoke。管理媒体 DELETE 同步清理对象，Worker 每日重试软删除资产的失败清理，并清理过期作业上传会话。未绑定通用附件清理、stale processing 告警和 Worker 心跳告警尚未形成生产调度闭环。字段和错误码以 `API.md` 为唯一权威，本文只描述处理与运行语义。
- Submission 绑定时清除 `media_asset.pendingExpiresAt`，并在同一事务内完成附件数量、总大小和重复 ID 校验；该生命周期已实现并有后端回归测试。

## V1 目标

在单台 4C8G CVM 上可靠处理低并发视频。不追求 DRM、多码率、实时转码或分布式吞吐。课程视频源文件和播放产物保存在私有业务 R2 Bucket，本机磁盘只保存临时工作文件。

## COS 运行时配置

作业视频直传使用腾讯 COS；代码保留 `R2_PRIVATE_*` 名称用于现有 S3-compatible
confirm、HEAD、签名和清理链路。生产必须配置五个 `COS_*` 变量：

```text
COS_BUCKET
COS_REGION
COS_SECRET_ID
COS_SECRET_KEY
COS_STS_ENDPOINT
```

校验契约为 `COS_BUCKET == R2_PRIVATE_BUCKET`、`COS_REGION == R2_PRIVATE_REGION`，
并从 `R2_PRIVATE_ENDPOINT` 的 COS hostname 检查实际地域与 `COS_REGION` 一致。
`COS_STS_ENDPOINT` 没有隐式默认值；缺失、endpoint 非腾讯 STS 或地域不匹配时，授权
返回 `503 COS_STS_UNAVAILABLE`，ready 状态不能由配置失败产生。生产启动前运行
`pnpm ops:validate`；`/health/ready` 和 Media Worker 还会重复执行 fail-closed 校验。
`R2_BACKUP_*` 只供备份/容量一次性命令使用，不注入 Web 或 Worker。

服务端 CAM 身份只调用 `sts:GetFederationToken`；STS 临时策略只允许必要的 Multipart
actions，并绑定一个私有业务 Bucket 的一个服务端 Object Key，不得访问整个 Bucket 或
备份 Bucket。COS CORS 只允许精确的生产和显式管理端来源，禁止 `Allow-Origin: *`；
方法、请求头和暴露头按 `DEPLOYMENT.md` 的发布检查执行。

## 作业媒体（Assignment Media）

frozen spec §8-§10/§13-§14 的作业媒体语义：

- 每个后台 Assignment Version 或每次学员 Submission：媒体（图片 + 视频 + 附件）合计最多 100 个、合计 ≤1 GB，不设单文件大小上限；仅接受 MP4/WebM 与 JPEG/PNG/GIF/WebP/PDF/DOCX/XLSX/PPTX/TXT/CSV，明确禁止 ZIP/RAR 等压缩包。MIME、真实文件签名与扩展名必须匹配（例如 `video/mp4` 只接受 `.mp4`，`text/plain` 只接受 `.txt`）；历史内容超过新限制时保持只读可访问，再次保存/提交必须满足当前限制。
- 图片、PDF、附件继续走 Node 流式上传（`multipart/form-data`，ClamAV + 真实 MIME 校验，服务端决定 Bucket 与 Key），返回 `assetId` 而非永久 URL。
- 视频严格走腾讯 COS 分片直传：授权接口先校验 `COS_BUCKET/COS_REGION`、私有 Bucket 一致性并签发只绑定单个 Bucket + 单个 Key 的短期 STS 临时凭据（TC3-HMAC-SHA256 签名，建议有效期 2 小时；授权时断言 `COS_BUCKET === R2_PRIVATE_BUCKET`），STS 成功后才写入 `media_upload_session(pending)` 与 `media_asset(processing)`；缺少配置或 STS 不可用返回可恢复的 `503 COS_STS_UNAVAILABLE`，不留下持久化预留状态。浏览器用 COS 官方 SDK 分片上传（建议 8 MB/并发 3），Node 不接收视频字节、不保存视频临时文件、不接入转码；confirm 只对数据库绑定的 `sourceKey` 执行 HEAD，核对对象存在、大小与 Content-Type 后保持资产 `processing`，并创建 `media_job(status=pending)`。作业视频使用 `kind=video-scan`，管理后台视频使用 `kind=transcode`；两者都必须等 Media Worker 完成后才可变为 `ready`。HEAD 失败、大小或 MIME 不匹配时会话和资产同步进入失败状态，资产清除 `manifestKey` 并软删除，不能显示为成功。COS 未完成分片生命周期规则与未绑定资产清理任务负责残留清理；清理任务由 media worker 每日自动执行，不依赖外部 cron。
- 作业媒体对象 Key 为 `assignment-media/{userId}/{assetId}/original.{ext}`，由服务端生成并绑定上传者与资产 ID，不可覆盖、不可目录穿越、不可跨用户伪造。
- 媒体引用以 `media_asset` 为真源；正文只保存 `assetId` 与展示属性。草稿、发布版本、历史版本与 Submission 引用的资产不可删除（删除返回 `409 RESOURCE_IN_USE`）；移除编辑器节点只影响下一次保存产生的新版本。
- 私有资产读取一律使用短期签名 URL（默认 10 分钟），播放用原生 `<video controls playsInline preload="metadata">`，播放失败保留下载兜底。

## 处理链路

```text
Video direct upload
  -> authorize (small JSON)
  -> COS Multipart Upload (browser <-> COS)
  -> confirm database-bound sourceKey with HEAD
  -> media_asset(processing), media_job(pending)

Media Worker
  -> lease one PostgreSQL job
  -> HEAD private-business source
  -> download source to a worker-local temporary file
  -> ClamAV local-file scan
  -> FFprobe
  -> video-scan: media_asset(ready), no HLS
  -> transcode: FFmpeg single-rendition HLS
  -> upload an isolated manifest and segments generation
  -> verify manifest and every referenced segment
  -> media_asset(ready), media_job(succeeded)
  -> delete the worker temporary directory
```

当前 Worker 使用 PostgreSQL `FOR UPDATE SKIP LOCKED` 领取单个视频任务，写入两分钟租约并每 30 秒更新 `worker_heartbeat`。单实例并发固定为 1，单任务最长运行 4 小时（media-worker-size-budget-v1 §3.4），其中转码阶段独立预算 120min（`MEDIA_TRANSCODE_BUDGET_MS`，ffmpeg 超时 = `min(deadline 剩余, 120min)`）；ClamAV、FFprobe、下载、转码、manifest、分片或对象确认失败时，资产保持 `processing` 以等待自动重试并保留稳定错误原因，耗尽 4 次尝试后置为 `failed` 并创建 `media_failure` 告警；自动重试间隔为 30s/2min/5min 指数退避。HLS 源文件下载、产物上传、对象确认和临时目录清理均在 Worker 进程内完成，Web 请求不执行转码。作业视频不生成 HLS，只有 ClamAV 和 FFprobe 均完成后才可进入 `ready`。

图片和附件上传请求在安全扫描与 R2 写入完成后返回；视频 confirm 请求不等待 Worker。视频只在 Worker 临时目录保存源文件，下载受 HEAD 大小和磁盘余量约束，禁止把大文件完整读入 Node 内存。

图片和附件使用 `multipart/form-data`；视频使用 COS Multipart Upload，应用只处理授权、confirm 和任务调度。管理端只提交 `file, kind, title`，学员附件只提交 `file`；服务端决定 Bucket 和对象 Key。ClamAV 不可用、超时或报错时统一失败关闭，清理临时文件且不产生可用资产。

旧图片、普通附件和迁移期兼容视频入口使用 `multipart/form-data`；新视频路径不解析 multipart body。所有旧 multipart 图片和附件必须流式落盘，禁止把大文件完整读入内存。管理端旧路径只提交 `file, kind, title`，学员附件只提交 `file`；服务端决定 Bucket 和对象 Key。

管理图片、视频 authorize 和学员作业视频 authorize 可用 `Idempotency-Key`，管理视频请求体也支持 `idempotencyKey`；按 actor 和 endpoint 保留 24 小时，重放不重复创建资产/会话。流式 SHA-256 与元数据共同形成旧 multipart request hash。V1 全局旧 multipart 视频上传并发为 1，图片和附件合计并发为 4，使用 PostgreSQL 到期租约。新视频请求不受应用临时卷和视频 multipart 超时影响。当前已实现的图片和附件入口在 PUT 失败时也会按确定性 Key 尝试补偿删除 R2 对象。

## R2 隔离

```text
# public-assets bucket
site/home/{contentId}/{random}.{ext}
site/portfolio/{caseId}/{random}.{ext}
site/team/{memberId}/{random}.{ext}
site/brands/{brandId}/{random}.{ext}

# private-business bucket
media/source/{assetId}/original.{ext}
media/hls/{assetId}/job-{jobId}/attempt-{attempt}/index.m3u8
media/hls/{assetId}/job-{jobId}/attempt-{attempt}/segment-00000.ts
attachments/{userId}/{assetId}/original.{ext}
assignment-media/{userId}/{assetId}/original.{ext}

# backup bucket
postgres/{date}/staraigc.dump
```

- 公开 Bucket 绑定稳定自定义域名，只保存官网公开图片。
- 私有业务 Bucket 不开放公共访问，保存课程视频、HLS 和作业附件。
- 备份 Bucket 使用独立凭证；应用运行时凭证不能读写或删除备份，备份凭证不能访问业务媒体。
- 数据库保存 Bucket 类别和对象 Key，不持久化临时签名 URL。
- 应用只接受文档列出的 Key 命名空间，拒绝路径片段、反斜杠和相似前缀碰撞；客户端不能自行指定 Bucket。

## 简单 HLS

- 单码率 H.264/AAC、MPEG-TS 分片，目标分片时长约 6 秒。
- 视频最高 `1920x1080`、最高 30fps，不放大低分辨率源文件；AAC 固定 128kbps。
- 不生成 master playlist，不做自适应码率、DRM、AES 内容加密或水印。
- FFmpeg 输出使用 `assetId + jobId + attempt` 的可追踪 generation 路径；租约接管和人工重试不会复用其他 Worker 的 HLS 对象。
- 数据库只在确认源对象、manifest 和 manifest 引用的每个分片存在后写入 `manifest_key` 并转为 `ready`；manifest 或分片缺失时补偿删除已上传 HLS 对象。
- 管理列表只复核当前分页中的对象，发现损坏资产时降级并重读同一页，避免跨页漏项和扫描整个媒体库；`total` 是该页稳定后的数据库状态计数，不表示未访问页面已重新扫描对象。详情、预览、播放和课程发布在使用资产前复核对象并持久化失败状态。
- Worker 固定并发 `1`，不根据队列长度自动提高并发。

## 播放授权

1. `/api/me` 课程播放 token 绑定 `userId + lessonId + assetId`，manifest 同时要求同一用户 Cookie Session，并重新检查发布状态和资格。
2. `/api/admin` 预览 token 绑定 `userId + assetId`，manifest 重新检查管理角色、`media.read` 和资产对象权限。
3. `/api/public` 案例 token 绑定 `caseId + assetId`，无需 Cookie，但 manifest 重新检查案例 active 和资产 ready；它不能用于课程视频。
4. M3U8 端点读取 manifest，将分片 Key 重写为短时 R2 签名 URL。
5. 浏览器直接从 R2 拉取分片，API 不代理视频字节。token 不接受为认证 Bearer。

Token 默认有效期 10 分钟，R2 分片签名 URL 默认 15 分钟。资格撤销或过期会阻止获取新 token 和 manifest；已经签发的分片 URL 最多保留 15 分钟残余访问窗口。

manifest URL 不得进入应用日志或错误上报。Web 请求日志将 playback 路径中的 token 替换为 `[REDACTED]`，并丢弃 query；不记录 Cookie、M3U8 内容或签名分片 URL。仓库外的反向代理/CDN access log 必须按 `DEPLOYMENT.md` 验收，在此之前不得通过生产播放安全门禁。

## PostgreSQL 租约队列

- Worker 作为同仓库独立长驻进程运行，命令固定为 `pnpm worker:media`，不嵌入 Web 进程。
- Worker 每 3 秒查询可领取任务，使用 `FOR UPDATE SKIP LOCKED`。
- 领取时写 `lease_owner` 和 `lease_expires_at`，每 30 秒续租，初始租约 2 分钟（任务级租约不变）。
- 单任务最长运行 4 小时（media-worker-size-budget-v1 §3.4），超时终止 FFmpeg 并进入重试；转码阶段独立预算 120min（ffmpeg 超时 = `min(deadline 剩余, 120min)`），转码不再静默吃掉全部剩余时间。
- 上传请求租约 `MEDIA_UPLOAD_LEASE_TTL_MS` 为 60 分钟，只覆盖 multipart body 接收（parse）阶段；finalize 之后的 ClamAV 扫描与对象上传不受租约约束。
- 自动最多尝试 4 次（3 次自动重试）；非最终失败写入 `next_attempt_at = now + 退避`（attempts 1→30s、2→2min、3→5min），未到时间不得领取；`MEDIA_WORKER_TIMEOUT`（SIGTERM/部署/任务中止）不进入退避，立即允许其他 Worker 接管。人工重试清空资产旧 manifest 和错误字段，创建新的 pending replacement job，不覆盖原失败任务记录；连续点击在存在 active job 时复用该任务。
- 每次租约执行使用独立的 `media/hls/{assetId}/job-{jobId}/attempt-{attempt}/` 输出前缀；只有持有未过期租约的 Worker 可以发布 `manifestKey`。失去租约的 Worker 只清理自己的 generation，不能覆盖或删除接管 Worker 的 HLS 对象。读取兼容历史无 generation 路径和随机 attempt 路径。
- `running` 任务必须同时有非空 `lease_owner` 和未过期 `lease_expires_at`；进入 `pending/succeeded/failed` 时清理租约。
- 目标运维语义是 Worker 超过 2 分钟无心跳时生成系统告警和邮件通知；当前 Worker 只会定期写入 `worker_heartbeat`，stale 检测、告警和邮件通知尚未在仓库内接线。
- FFmpeg 输出配置固定为本文单码率规格；单实例并发为 1，不根据队列长度自动扩容。

## 取消处理中任务

管理端与作业端都能主动取消 confirm 之后处理中（`processing`）的视频（media-task-cancel-v1）：

- 管理端 `POST /api/admin/media-assets/:assetId/cancel-processing`（`media.write`），作业端 `POST /api/me/assignments/:assignmentId/media/:assetId/cancel-processing`（仅本人 `ownerUserId`）。
- 事务内把 active `media_job`（pending/running）置终态 `failed + MEDIA_JOB_CANCELLED` 并清空 `leaseOwner/leaseExpiresAt/nextAttemptAt`、写 `finishedAt`，**不进入自动重试**；`mediaAsset` 置 `failed + MEDIA_JOB_CANCELLED`、清 `manifestKey`；写 `media.video.cancel_processing` 审计。
- 事务提交后复用 `deleteMediaAssetStorage` 删除源对象与已上传 HLS 对象；清理失败走既有 `systemAlert` 补偿路径。
- 幂等：已 `failed + MEDIA_JOB_CANCELLED` 重复取消返回成功；`ready` 或其他终态返回 `409 MEDIA_STATE_CONFLICT`。不新增状态枚举，前端按 `MEDIA_JOB_CANCELLED` 显示"已取消"。
- 在途 Worker 不新增代码：取消置终态并清租约后，Worker 下一次 `renewMediaJobLease`（每 30s）失败 → `taskController.abort()` → 本地 ffmpeg 被杀、workDir 清理；`failMediaJob` 因租约/状态冲突不覆盖取消结果。已上传 HLS 由取消接口删除，Worker 侧只清理自己 generation，幂等。

## 删除和清理

以下是冻结的清理语义。管理媒体已实现引用检查、软删除、同步对象清理、幂等重试和失败告警；长驻 Worker 每日重试失败的软删除清理，并处理过期作业上传会话。通用附件、全局临时目录和告警检测仍需要外部 scheduler。

- 删除前检查课程小节、案例、站点内容、团队、品牌、社交账号和提交附件引用。
- 有引用时返回 `409 RESOURCE_IN_USE`，不自动解除业务关系。
- 管理媒体无引用时先软删除，再在同一 DELETE 请求中删除 source 与该资产 HLS 前缀对象；清理失败保留软删除记录并告警，重复 DELETE 幂等重试对象清理。
- 视频清理按 `media/hls/{assetId}/` 前缀列举并删除 manifest 与全部分片，同时删除数据库记录的源对象，避免只依赖 `manifest_key` 遗漏残片。
- 单次上传请求和 Worker 单任务结束时会清理临时文件；Worker 每日 cleanup 会按命名规则扫描 `MEDIA_TEMP_DIR`，删除超过 24 小时的 `worker-{assetId}-*` 目录与 `upload-*.tmp` multipart 残留（media-worker-size-budget-v1 §5），避免 SIGKILL/OOM 后残留撑爆临时卷；临时卷可用空间低于 21GB 门槛时写 `capacity_threshold` 告警。
- 历史遗留附件对象使用 `attachments/{userId}/{assetId}/original.{ext}`；遗留上传端点已移除，存量对象没有 assignment scope，不能再绑定作业版本或提交。清理 service 会在 24 小时后对未引用资产执行软删除和对象删除，生产调度由外部 scheduler 负责。作业提交只认领 `assignment-media/{userId}/` 资产，并在同一事务写入 submission 与附件关系、清除到期时间。
- 作业域删除（assignment-media-lifecycle-fix-v1 §4.1）：`DELETE /api/admin/courses/:courseId/assignments/:assignmentId/media/:assetId`（`assignments.write`）与 `DELETE /api/me/assignments/:assignmentId/media/:assetId`（学员本人）只允许删除未绑定资产（`image/video/attachment`）。事务内**先锁 `media_asset` 行再查引用**（防止删除与保存版本/提交的竞态）；有 active job 返回 `409 MEDIA_ASSET_BUSY`，被版本/提交引用返回 `409 RESOURCE_IN_USE`。软删后立即移出 in-flight 配额，对象清理复用同一 `deleteMediaAssetStorage` 补偿路径；重复删除幂等。作业软删后端点仍可用（assignment 查询不带 `deletedAt` 过滤）。
- 作业域管理端取消：`POST /api/admin/courses/:courseId/assignments/:assignmentId/media/:assetId/cancel-processing`（`assignments.write`，与作业上传权限对齐，不要求 `media.write`）复用 `cancelProcessingMediaAssetInTransaction`；非管理员只能取消本人上传。
- 删除作业：`softDeleteAssignment` 在同事务 hard delete“无提交历史版本”的 `assignment_version_attachment` 行（释放仅被版本引用的媒体），保留有提交历史版本的附件行，保证学员历史题目图片可用；提交引用媒体仍不可删。
- 目标语义是 `processing` 超过 3 小时且无有效任务的资产生成告警；当前没有 stale processing detector。
- R2 临时上传对象设置 7 天生命周期；正式源文件和 HLS 不自动过期。

## 容量策略

三个 Bucket 合计预算 500 GB，其中备份预留 100 GB，公开资源和私有业务资源合计最多 400 GB。

- `src/modules/media/capacity.ts` 提供纯容量策略 `evaluateBucketCapacity`，统一接收公开资源、私有业务资源和备份 Bucket 的字节数；容量单位按 `1 GB = 1024^3` 字节计算。
- 容量达总预算 80% 时生成告警。
- 达 90% 时生成严重告警；容量快照不阻断媒体上传或数据库备份。
- 一次性 `storage:capacity` 命令分页执行 R2 `ListObjectsV2`，按 Bucket 和 `media/`、`assignment-media/`、`attachments/`、`postgres/` 前缀汇总，写入 PostgreSQL `storage_capacity_snapshot`；命令失败时会持久化 `capacity_threshold` 告警。生产环境的 30 分钟 scheduler 和外部告警通知仍需要部署环境接线。
- 采集结果仅供内部运维分析；V1 起由管理员系统状态监控 `GET /api/admin/operations/status` 只读展示最近一条快照（要求真实 admin 角色与 `operations.read`），不通过公开或教师可见接口暴露。采集失败保留旧值并生成告警，不写入假零值。
