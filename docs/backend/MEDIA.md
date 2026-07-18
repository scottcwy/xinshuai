# 媒体处理

## 当前实现状态

- `media_asset/media_job` 三方言 Schema、状态转移策略、三 Bucket 确定性 Key policy、上传大小/MIME 边界、ClamAV/FFprobe 适配接口和临时文件清理已实现并有 backend 契约测试。
- 媒体 service 会校验 `source_key` 与 `bucket_class` 的命名空间一致；任务进入 `running` 必须持有未过期租约，离开 `running` 必须清理租约，自动重试最多三次。
- `/api/admin/media-assets` 的请求/响应字段尚未在 `API.md` 冻结；上传路由、数据库写入、Worker、HLS 和播放授权保持 `PLANNED`，不得由实现自行扩展契约。

## V1 目标

在单台 4C8G CVM 上可靠处理低并发视频。不追求 DRM、多码率、实时转码或分布式吞吐。课程视频源文件和播放产物保存在私有业务 R2 Bucket，本机磁盘只保存临时工作文件。

## 处理链路

```text
Dashboard upload
  -> API streams to temporary file
  -> MIME / ClamAV / FFprobe validation
  -> upload source to private-business bucket
  -> create media_asset(processing)
  -> create media_job(pending)

Media Worker
  -> lease one PostgreSQL job
  -> download source
  -> FFmpeg single-rendition HLS
  -> upload manifest and segments
  -> media_asset(ready), media_job(succeeded)
  -> delete temporary files
```

上传请求不等待 FFmpeg。必须流式落盘，禁止把大视频完整读入内存。

## R2 隔离

```text
# public-assets bucket
site/home/{contentId}/{random}.{ext}
site/portfolio/{caseId}/{random}.{ext}
site/team/{memberId}/{random}.{ext}
site/brands/{brandId}/{random}.{ext}

# private-business bucket
media/source/{assetId}/original.{ext}
media/hls/{assetId}/index.m3u8
media/hls/{assetId}/segment-00000.ts
attachments/{userId}/{submissionId}/{assetId}/{random}.{ext}

# backup bucket
postgres/{date}/staraigc.dump
```

- 公开 Bucket 绑定稳定自定义域名，只保存官网公开图片。
- 私有业务 Bucket 不开放公共访问，保存课程视频、HLS 和作业附件。
- 备份 Bucket 使用独立凭证；应用运行时凭证不能读写或删除备份，备份凭证不能访问业务媒体。
- 数据库保存 Bucket 类别和对象 Key，不持久化临时签名 URL。
- 应用只接受文档列出的 Key 命名空间，拒绝路径片段、反斜杠和相似前缀碰撞；客户端不能自行指定 Bucket。

## 简单 HLS

- 单码率 H.264/AAC、MPEG-TS 分片，目标分片时长 6 秒。
- 最长边不超过 1080p，不放大低分辨率源文件。
- 不生成 master playlist，不做自适应码率、DRM、AES 内容加密或水印。
- FFmpeg 输出使用资产 ID 的确定性路径，重试不产生无法追踪的新对象。
- Worker 固定并发 `1`，不根据队列长度自动提高并发。

## 播放授权

1. `POST /api/me/lessons/:lessonId/playback-token` 校验用户、邮箱验证、课程发布状态和访问策略。
2. `restricted` 课程额外校验当前有效课程访问资格。
3. 返回短时、单用户、单媒体资产 token。
4. M3U8 端点再次校验 token，读取 manifest，将分片 Key 重写为短时 R2 签名 URL。
5. 浏览器直接从 R2 拉取分片，API 不代理视频字节。

Token 默认有效期 10 分钟，R2 分片签名 URL 默认 15 分钟。资格撤销或过期会阻止获取新 token 和 manifest。

## PostgreSQL 租约队列

- Worker 每 3 秒查询可领取任务，使用 `FOR UPDATE SKIP LOCKED`。
- 领取时写 `lease_owner` 和 `lease_expires_at`，每 30 秒续租，初始租约 2 分钟。
- 单任务最长运行 2 小时，超时终止 FFmpeg 并进入重试。
- 自动最多尝试 3 次；人工重试创建新任务记录，不覆盖原失败记录。
- `running` 任务必须同时有非空 `lease_owner` 和未过期 `lease_expires_at`；进入 `pending/succeeded/failed` 时清理租约。
- Worker 超过 2 分钟无心跳时生成系统告警和邮件通知。

## 删除和清理

- 删除前检查课程小节、案例、团队作品和提交附件引用。
- 有引用时返回 `409 RESOURCE_IN_USE`，不自动解除业务关系。
- 无引用时先软删除，再通过可重试清理任务删除 R2 对象。
- Worker 启动时和每日清理超过 24 小时的本地临时目录。
- `processing` 超过 3 小时且无有效任务的资产生成告警。
- R2 临时上传对象设置 7 天生命周期；正式源文件和 HLS 不自动过期。

## 容量策略

三个 Bucket 合计预算 100 GB，其中备份预留 20 GB，公开资源和私有业务资源合计最多 80 GB。

- `src/modules/media/capacity.ts` 提供纯容量策略 `evaluateBucketCapacity`，统一接收公开资源、私有业务资源和备份 Bucket 的字节数；容量单位按 `1 GB = 1024^3` 字节计算。
- 容量达总预算 80% 时生成告警。
- 达 90% 时禁止新视频上传，但不得阻断数据库备份。
- 策略只负责阈值计算和上传阻断结果，不自行读取 R2 或创建媒体上传路由；R2 容量采集器和 Dashboard 容量读数 API 的字段仍待冻结。
- Dashboard 分别展示公开资源、课程媒体、附件、备份和合计容量。
