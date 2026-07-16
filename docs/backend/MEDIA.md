# 媒体处理

## 第一版目标

在单台 4C8G CVM 上可靠处理低并发视频，不追求 DRM、多码率、实时转码或分布式吞吐。源文件和播放产物保存在私有 Cloudflare R2 Bucket 中，本机磁盘只保存临时工作文件。公开和私有 Bucket 合计容量预算约 100 GB。

## 处理链路

```text
管理后台上传
  -> API 流式写入临时目录
  -> 文件类型、ClamAV、FFprobe 校验
  -> 上传 source 到私有 R2
  -> 创建 media_asset(processing)
  -> 创建 media_job(pending)

Media Worker
  -> PostgreSQL 领取一个任务
  -> 从 R2 下载 source 到临时目录
  -> FFmpeg 生成单码率 HLS
  -> 上传 manifest 和 segments 到 R2
  -> 更新 media_asset(ready) 和 media_job(succeeded)
  -> 删除本地临时文件
```

上传请求不得等待 FFmpeg。第一版保留旧接口的 multipart 形式，但必须流式落盘，禁止通过 `request.formData()` 把大型视频完整读入内存。

## R2 对象布局

```text
# 公开资源 Bucket: staraigc-public
site/home/{contentId}/{random}.{ext}
site/portfolio/{caseId}/{random}.{ext}
site/team/{memberId}/{random}.{ext}
site/brands/{brandId}/{random}.{ext}

# 私有资源 Bucket: staraigc-private
media/source/{assetId}/original.{ext}
media/hls/{assetId}/index.m3u8
media/hls/{assetId}/segment-00000.ts
media/plain/{assetId}/video.mp4
attachments/{userId}/{resourceId}/{random}.{ext}
backups/postgres/{date}/staraigc.sql.gz
```

`staraigc-public` 绑定稳定的公开自定义域名，用于官网图片并允许长期缓存。`staraigc-private` 不开放公共访问，用于课程视频、HLS、作业附件和数据库备份。数据库保存 Bucket 类型和对象 Key，不持久化临时签名 URL。

## 简单 HLS

- 单码率 HLS。
- 视频编码 H.264，音频编码 AAC。
- MPEG-TS 分片，每片目标时长 6 秒。
- 最长边不超过 1080p，不放大低分辨率源文件。
- 不生成 master playlist，不做自适应码率。
- 不做 DRM、AES 内容加密或水印。
- FFmpeg 输出目录使用资产 ID，重复执行覆盖同一确定性路径。

Worker 在 4C8G 单机上固定并发为 `1`。不得根据队列长度自动提升并发，否则 PostgreSQL、ClamAV、API 和 FFmpeg 会争抢内存。

## 播放授权

1. `POST /api/lessons/:lessonId/playback-token` 校验登录、课程发布状态、课程授权和到期时间。
2. 返回短时、单用户、单媒体资产 token。
3. M3U8 端点再次校验 token，从 R2 读取 manifest。
4. 端点把每个分片 Key 改写为短时 R2 签名 URL，再返回 M3U8 内容。
5. 浏览器直接从 R2 拉取分片，API 不代理视频字节。

Token 建议有效期 10 分钟，R2 分片签名 URL 建议有效期 15 分钟。完成播放后不要求主动撤销；授权撤销会阻止下一次获取 token 或 manifest。

## 数据库轮询

- Worker 每 3 秒查询可领取任务。
- 使用 PostgreSQL `FOR UPDATE SKIP LOCKED` 领取任务。
- 领取时写 `lease_owner` 和 `lease_expires_at`。
- Worker 每 30 秒续租，初始租约 2 分钟。
- 单任务最长运行 2 小时，超时后终止 FFmpeg 并进入重试。
- 自动尝试最多 3 次，超过后标记 `failed`。
- 管理员手动重试创建新任务记录，不覆盖旧失败记录。

## 删除和清理

- 删除前检查课程小节、案例和团队作品集引用。
- 有引用时返回 `409`，不自动解除业务关系。
- 无引用时先写 `deleted_at`，异步删除 R2 对象。
- Worker 启动时和每日定时清理超过 24 小时的本地临时目录。
- `processing` 超过 3 小时且无有效任务的资产标记为异常，供管理员重试。
- R2 临时上传对象设置 7 天生命周期；正式源文件和 HLS 不自动过期。

## 容量约束

100 GB 是两个 Bucket 的合计容量预算，不是可以无限透支的缓存。后台必须分别展示公开资源、私有媒体、附件和备份的估算容量，并显示合计值；达到 80% 时告警、90% 时禁止新视频上传。官网公开图片、数据库备份和作业附件都计入预算。
