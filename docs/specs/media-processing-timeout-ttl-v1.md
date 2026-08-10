# 媒体处理超时与播放有效期规格 v1

> 状态：`FROZEN`（实现：`IMPLEMENTED`；2026-08-10 修订：ClamAV 扫描预算收紧为 2MB/s + 120s 余量，新增 Worker 自动重试指数退避 30s/2min/5min，共 4 次尝试；上传上限与作业媒体配额已由 `docs/specs/media-upload-limits-v2.md` 取代；**Worker 任务总时长 ≤2h、下载上限 30min、下载速率 5MB/s 条款已由 `docs/specs/media-worker-size-budget-v1.md` 取代**）
>
> 关联规格：`docs/specs/video-media-cos-direct-upload-v1.md`（§11.1 可恢复性与故障边界）。
> 本规格细化该规格中"单请求超时"的语义，并补充 HLS 分片签名有效期与服务端上传上限契约。

## 1. 目标

消除两类生产缺陷：① 大文件处理被"整操作硬超时"杀死；② 长视频播放因分片签名有效期短于视频时长而断流。同时把服务端视频上传上限与处理能力对齐。

## 2. 范围与边界

### 2.1 REQUIRED

- **HLS 分片签名有效期**：`HLS_SEGMENT_URL_TTL_SECONDS` 必须大于系统允许的最大可播放视频时长。系统不设独立时长上限，实际边界由"单视频 ≤5GB（管理端，v2）+ Worker 任务总时长 ≤4h（由 `docs/specs/media-worker-size-budget-v1.md` 取代原 ≤2h 条款）"决定；取 **86400s（24h）** 覆盖全部可行视频。契约测试必须断言该值 ≥ 86400 且 ≥ Worker 最大任务时长。
- **ClamAV 扫描超时**：由"整次扫描固定 30s"改为**大小感知总预算**：估算耗时不超过基础预算的小文件取 30s 下限；估算耗时超过基础预算时取 `min(安全上限 30min, 文件大小 / 最低扫描速率 + 余量)`，并保留 `signal` 取消与 403/404 等确定性错误不重试的语义。最低扫描速率与余量作为可配置常量（默认 2MB/s、余量 120s），另设安全上限（30min）防失控。修订依据：生产 02:04–02:31 UTC 的 187–297MB 视频在 10MB/s+60s（≈90s）预算下偶发 `MEDIA_SCAN_UNAVAILABLE`，实测吞吐可被并发扫描拖到 <3.3MB/s，故取保守速率 2MB/s + 120s 余量。
- **R2/COS 下载超时**：由"整对象下载固定 30s"改为**连接/首字节空闲超时（保持 30s）+ 大小感知主体预算**：已知 `expectedSizeBytes` 且估算耗时超过基础预算时，主体预算为 `min(安全上限, 大小 / 最低下载速率 + 余量)`；估算耗时不超过基础预算或未知大小时使用宽松固定预算（默认 10min）。**本条款的数值（默认最低速率 5MB/s、安全上限 30min）已由 `docs/specs/media-worker-size-budget-v1.md` §3.2 取代为 2MB/s、60min**；重试（≤3 次）、退避、abort 传播与"403/404/大小不符立即失败"保持不变。
- **服务端上传上限对齐（已由 v2 取代）**：历史版本将 `ADMIN_VIDEO_MAX_BYTES` 从 4GB 改为 500MB；`docs/specs/media-upload-limits-v2.md` 起管理端视频 **5GB**、作业媒体合计 **100 个 / 1 GB**（无单文件上限），超限返回稳定错误码，客户端与服务端行为一致。
- **Worker 自动重试退避**：`media_job` 新增 `next_attempt_at`；非最终失败把任务置回 `pending` 并写入 `next_attempt_at = now + 退避`（attempts 1→30s、2→2min、3→5min 指数退避），领取条件为 `next_attempt_at` 为空或已到点，领取时清空。自动尝试上限 4 次（3 次重试），耗尽后资产置 `failed` 并创建 `media_failure` 告警。`MEDIA_WORKER_TIMEOUT`（SIGTERM/部署/任务中止）不进入退避，立即允许其他 Worker 接管。

### 2.2 非目标

- Worker 实例数量/横向扩容方案（另行评审，不进本规格）。
- HLS/CDN 缓存与 manifest 校验缓存（P2，另行评审）。
- 监控指标（队列/时长/失败率，P2，另行评审）。
- 上传会话、STS、幂等等其他有效期（24h/2h）保持不变。

## 3. 数据与接口

- 常量（实现位置）：
  - `src/modules/media/manifest.ts` → `HLS_SEGMENT_URL_TTL_SECONDS = 86_400`
  - `src/modules/media/clamav.ts` → `MEDIA_CLAMAV_FILE_SCAN_TIMEOUT_MS` 语义改为"空闲/最小预算"，新增 `MEDIA_CLAMAV_SCAN_RATE_BYTES_PER_SEC = 2 * 1024 * 1024`、`MEDIA_CLAMAV_SCAN_BUDGET_MARGIN_MS = 120 * 1000` 与安全上限 `MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS`
  - `src/modules/media/policy.ts` → `MEDIA_MAX_JOB_ATTEMPTS = 4`，新增 `MEDIA_JOB_RETRY_BACKOFF_MS = [30s, 2min, 5min]` 与 `computeMediaJobRetryDelayMs`
  - `src/config/db/schema.*` → `media_job.next_attempt_at`（可空 timestamp）
  - `src/modules/media/r2.ts` → `R2_REQUEST_TIMEOUT_MS` 语义改为"连接/首字节空闲预算（小操作保持 30s）"，下载新增大小感知预算常量（`R2_DOWNLOAD_RATE_BYTES_PER_SEC`、`R2_DOWNLOAD_BUDGET_MARGIN_MS`、`R2_DOWNLOAD_UNKNOWN_SIZE_BUDGET_MS`）与安全上限 `R2_DOWNLOAD_BUDGET_CAP_MS`
  - `src/modules/media/admin-video-upload.ts` → `ADMIN_VIDEO_MAX_BYTES = 500 * 1024 * 1024`
- 行为契约：
  - 分片 URL `X-Amz-Expires` 必须 ≥ 86400s。
  - 大小感知预算只放大"网络/扫描耗时"；错误分类（403/404/签名/大小不符立即失败、5xx/系统错误有限重试）不变。
  - 服务端与客户端拒绝超限上传使用同一错误语义（`video-too-large` / 稳定服务端错误码）。

## 4. 验收

- 单元/契约测试：
  - 断言 `HLS_SEGMENT_URL_TTL_SECONDS ≥ 86_400` 且 ≥ `MEDIA_WORKER_MAX_RUNTIME_MS / 1000`。
  - 预算公式：小文件不放大（取 30s 下限），大文件按公式放大；未知大小走空闲超时。
  - 确定性错误不因预算放大而重试；`signal` 取消仍即时生效。
  - 退避契约：`computeMediaJobRetryDelayMs(1/2/3) = 30s/2min/5min`，达到上限返回 0；`pending` 任务在 `next_attempt_at` 之前不可领取，到点领取后字段清空。
  - admin 上传 >5GB 被拒、作业媒体 >1GB 或 >100 个被拒（服务端与客户端双侧断言，见 v2）。
- 生产验证（CVM 内网）：5GB 级视频完成下载 + 扫描不触发超时失败（ClamAV 安全上限已提至 60min）；≥30 分钟视频完整播放跨过 15 分钟关卡（旧 TTL 会断）。
