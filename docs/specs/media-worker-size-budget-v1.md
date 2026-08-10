# MediaWorker 大文件处理预算规格 v1

> 状态：`FROZEN`（实现：`PLANNED`；2026-08-11 按审核意见修订：速率假设统一为最坏 2MB/s、新增转码独立预算 120min、临时卷推导重写、stop_grace_period 降 30min、新增崩溃残留清理）
>
> 关联规格：`docs/specs/media-upload-limits-v2.md`（上传上限 5GB/50MB/作业 1GB）、`docs/specs/media-processing-timeout-ttl-v1.md`（本规格取代其"Worker 任务总时长 ≤2h"、"下载上限 30min"、"下载速率 5MB/s"条款）、`docs/specs/media-task-cancel-v1.md`（取消处理中任务）。

## 1. 目标

管理端视频上限提高到 **5 GB** 后，MediaWorker 全链路（下载 → 扫描 → 转码 → HLS 上传）必须**正常时快、最坏情况不超安全上限**。本规格冻结各阶段预算数值，统一"最坏速率估算 + 余量"原则，并同步部署联动配置与崩溃残留清理。

## 2. 预算原则（审核修订：速率取最坏值）

> **预算 = 最坏情况估算耗时 + 余量**；估算速率一律取**生产实测最坏吞吐 2MB/s**（旧规格记录：并发扫描实测可被拖到 <3.3MB/s，取 2MB/s 为保守下限）。
> **安全上限是"允许的最长时间"，不是等待时间**：实际吞吐高于 2MB/s 时任务提前完成并返回，预算不造成虚等；吞吐跌到 2MB/s 时预算恰好覆盖估算 + 余量，不触发超时。

禁止以"名义速率（5–10MB/s）计算预算 + 高安全上限"的方式宣称最坏兜底——该方式下安全上限对 5GB 永不参与，最坏吞吐会被按名义速率算出的短预算硬掐断（审核 P0-1）。

## 3. REQUIRED

### 3.1 ClamAV 扫描预算（保持现状，流式路径对齐）

- 速率：`MEDIA_CLAMAV_SCAN_RATE_BYTES_PER_SEC` **保持 2MB/s**（审核 P0-1）。
- 余量：`MEDIA_CLAMAV_SCAN_BUDGET_MARGIN_MS` **保持 120s**。
- 安全上限：`MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS` **保持 60min**。
- 预算推导：5GB → 2560s + 120s = **44.7min** < 60min ✅；触发 cap 的文件 >6.68GB。
- 流式上传路径 `src/modules/media/upload-service.ts` 的 `createClamAvScanner`（现固定 30s）改为复用 `computeClamAvScanTimeoutMs`，与 Worker 同一套预算。

### 3.2 R2/COS 下载预算（速率与上限修订）

- 速率：`R2_DOWNLOAD_RATE_BYTES_PER_SEC` 由 **5MB/s → 2MB/s**（审核 P0-1）。
- 余量：`R2_DOWNLOAD_BUDGET_MARGIN_MS` **保持 60s**。
- 安全上限：`R2_DOWNLOAD_BUDGET_CAP_MS` 由 **30min → 60min**（5GB 时 cap 不参与，仅防 >6.91GB 失控对象）。
- 预算推导：5GB → 2560s + 60s = **43.7min** < 60min ✅。
- 重试语义：单 attempt 预算 43.7min；`R2_MAX_ATTEMPTS = 3` 下最坏 3 次 attempt 共 ~131min，计入单任务总预算（见 §3.4）。

### 3.3 R2/COS 上传预算（新增，putObject 大小感知）

- 现状：`putObject` 每次尝试固定 `R2_REQUEST_TIMEOUT_MS = 30s`，5GB 流式上传必超时、50MB 图片慢网边缘。
- 新增公式（审核 P1-4，明确与下载 unknown-size 分支的差异）：
  > `uploadBudgetMs = min(60min, max(30s, size / 2MB/s + 60s))`
  - 已知大小（`putObject` 通过 `stat` 获取）直接按公式计算；小文件（估算 ≤30s）取 30s 基础预算，**不套用下载的 unknown-size 10min 分支**。
  - 安全上限 60min，与下载一致。
- 预算推导：5GB → 2560s + 60s = **43.7min** < 60min ✅。
- Worker HLS 分片（小对象）走 30s 基础预算，不受影响。

### 3.4 Worker 单任务总时长与转码独立预算（审核 P1-1/P2-1）

- `MEDIA_WORKER_MAX_RUNTIME_MS` 由 **2h → 4h**（用户拍板，防任务无限卡住）。
- **新增转码独立预算** `MEDIA_TRANSCODE_BUDGET_MS = 120min`（用户拍板）：Worker 的 ffmpeg 阶段超时 = `min(deadline 剩余, 120min)`，转码不再静默吃掉全部剩余时间。
- 预算分配（单 attempt，2MB/s 最坏）：
  | 阶段 | 预算 | 说明 |
  |---|---|---|
  | 下载 | 43.7min | 单 attempt；3 次重试最坏 ~131min |
  | ClamAV 扫描 | 44.7min | 单 attempt |
  | 转码 | 120min | 独立预算，硬上限 |
  | HLS 上传 | ~18min | 分片上传，小对象 30s/个 |
  | **合计** | **~226min < 240min** | 4h 闭合，余 ~14min |
- 边界（审核 P2-1）：120min 覆盖典型 5GB/1080p30（≈2h 内容，约 1× 实时）；极端输入（更高分辨率/帧率/时长组合，`validateTranscodeInput` 不设时长上限）可能触发转码超时并进入重试，属预期边界；验收补目标机型基准验证（见 §8）。
- 下载重试（3 次 attempt 全失败 ~131min）与扫描/转码组合可能逼近 240min 上限；总 deadline 4h 是最终兜底，超时按 `MEDIA_WORKER_TIMEOUT` 语义处理（不进入退避，立即允许接管）。

### 3.5 Worker 磁盘余量与临时卷（审核 P1-3/P2-2）

- `MEDIA_WORKER_DISK_MARGIN_BYTES` 由 **8GB → 16GB**。
- `VIDEO_TEMP_SPACE_MARGIN_BYTES`（`src/modules/media/upload-service.ts`）同步 **8GB → 16GB**。
- HLS 输出表述（审核 P2-2）：`buildFfmpegArgs` 未设 `-b:v/-crf`，输出大小无码率上限，**不承诺"最多 4GB"**；16GB 余量按覆盖 HLS 输出上限设计。
- 临时卷要求（审核 P1-3，推导重写）：
  - 校验语义：app 与 Worker 的磁盘校验都是"**同一 free 池剩余 ≥ 21GB**"，两个 21GB 门槛**不可相加**。
  - 正确推导：**峰值已用（app 流式 5GB + Worker 源 5GB + HLS 输出按 16GB margin 覆盖）+ 单一 free 门槛 21GB ≈ 47GB → 取 ≥48GB**。
  - `docs/backend/DEPLOYMENT.md` 由"不得小于 20GB"改为：**临时卷所在文件系统 ≥48GB，且与 postgres/备份分盘或计入宿主机总量**（4C8G CVM 默认盘需核实）。
- 转码中途磁盘复查：当前只在下载前检查一次，转码中磁盘写满风险未覆盖——列为非目标，另行评审（见 §9）。

### 3.6 上传请求租约（审核 P2-5，语义修正）

- `MEDIA_UPLOAD_LEASE_TTL_MS` 由 **2min → 60min**。
- **语义修正**：租约只覆盖 **multipart body 接收（parse）阶段**——`finalizeMediaUploadRequest` 是最后一个检查 `leaseExpiresAt` 的点；finalize 之后的 ClamAV 扫描与 putObject 上传不受租约约束。
- 速率要求：60min 租约要求客户端上传持续 ≥ ~1.4MB/s（1MB/s 时 5GB = 85min 必过期）；低于该速率属于弱网边界，主流路径（COS 直传）不受影响。
- **`DIRECT_VIDEO_LEASE_TTL_MS = 2min` 不需要改**：它只覆盖 authorize 调用（秒级），与流式 body 接收无关。

## 4. 部署联动

- `compose.prodlike.yml`：`media-worker.stop_grace_period` 由 **2h → 30min**（审核 P2-7）：
  - 理由：`runMediaWorkerProcess` 收到 SIGTERM **立即 abort 在途任务**（`MEDIA_WORKER_TIMEOUT`，不进入退避），并非"让任务跑完"；收尾 = abort 传播 + workDir 清理 + DB 写回，秒级即可完成，30min 留足余量。
  - `docs/backend/DEPLOYMENT.md` 中"当前轮处理结束后退出"的表述同步改为"收到 SIGTERM 即中止在途任务并收尾退出"。
- `compose.prodlike.yml`：ClamAV `cpus` **保持 0.5**（用户拍板；审核 P1-2）：速率假设 2MB/s 在 0.5 核下现实可行，4C8G 合计 4.0 不破；若实测吞吐 <2MB/s，再提 CPU/扩容并更新资源表。
- `HLS_SEGMENT_URL_TTL_SECONDS = 86400s` 仍覆盖 4h 任务，无需修改。
- 前端 `ASSIGNMENT_VIDEO_READY_TIMEOUT_MS = 60min` **保持，注明单次成功语义**（用户拍板；审核 P2-6）：作业视频为 `video-scan`（不转码），1GB @2MB/s 单次成功 = 下载 9.5min + 扫描 11.5min ≈ **21min < 60min**；连续失败重试（最多 4 次 ≈ 91.5min）可能超过 60min，由前端"处理未完成，请稍后重试"兜底，属预期边界。

## 5. 崩溃残留清理（新增，本批次；审核 P2-8）

- 问题：SIGKILL/OOM 后 `worker-{assetId}-*/` 目录与 app 解析中的 5GB 临时文件无清理路径（现有 `finally rm` 不覆盖强杀；每日 cleanup 只处理上传会话/软删对象，不扫 temp 目录）；`restart: unless-stopped` 反复崩溃可累积 21GB×N，撑爆 48GB 临时卷。
- REQUIRED：
  1. Worker 每日 cleanup 循环（`MEDIA_WORKER_CLEANUP_INTERVAL_MS`）增加**临时目录残留扫描**：删除超过 24h 的 `worker-*/` 与 multipart 临时文件（仅限 `MEDIA_TEMP_DIR` 内、按前缀/命名规则匹配，避免误删在途文件）。
  2. 磁盘告警：临时卷剩余空间低于阈值（如 21GB 门槛）时写入 `system_alert`，与现有磁盘检查共用语义。
- 实现位置：`src/modules/media/worker.ts`（cleanup 循环）、`src/modules/media/upload-service.ts`（临时文件命名/删除助手）。

## 6. 权威常量（实现位置）

- `src/modules/media/clamav.ts` → 速率/余量/cap **保持现状**（2MB/s、120s、60min）；仅流式路径复用函数。
- `src/modules/media/r2.ts` → `R2_DOWNLOAD_RATE_BYTES_PER_SEC` 5→2MB/s、`R2_DOWNLOAD_BUDGET_CAP_MS` 30→60min、新增上传预算常量与 `putObject` 大小感知逻辑。
- `src/modules/media/worker.ts` → `MEDIA_WORKER_MAX_RUNTIME_MS` 2h→4h、`MEDIA_WORKER_DISK_MARGIN_BYTES` 8→16GB、**新增** `MEDIA_TRANSCODE_BUDGET_MS = 120min`、cleanup 循环增加残留扫描。
- `src/modules/media/upload-service.ts` → `VIDEO_TEMP_SPACE_MARGIN_BYTES` 8→16GB、`createClamAvScanner` 复用预算函数。
- `src/modules/media/policy.ts` → `MEDIA_UPLOAD_LEASE_TTL_MS` 2→60min。
- `compose.prodlike.yml` → `stop_grace_period` 2h→30min；ClamAV `cpus` 保持 0.5。

## 7. 文档联动（审核 P2-3，补全清单）

- `docs/backend/API.md` → "请求体大小加 8 GB" → **16GB**；上传租约/临时卷描述同步。
- `docs/backend/MEDIA.md` → "单任务最长运行 2 小时" → **4h + 转码独立 120min**；租约 30s 续租/2min 初始租约描述核对（任务级租约不变，上传租约 60min 另述）。
- `docs/backend/DEPLOYMENT.md` → 临时卷 ≥48GB（文件系统要求、分盘）、stop_grace_period 30min 与 SIGTERM 语义、资源表 ClamAV 0.5 CPU 保持。
- `docs/backend/ROADMAP.md`（如涉及时长/容量条目）→ 同步。
- `docs/specs/media-processing-timeout-ttl-v1.md` → 旧条款"≤2h / 下载 30min / 5MB/s"标记由本规格取代。
- `docs/specs/media-upload-limits-v2.md` → 引用本规格的 Worker 预算节。

## 8. 验收（审核 P0-2/P2-4：分可单测 / 需集成）

### 可单测/契约断言（`pnpm check` 覆盖）

- 预算公式：`computeClamAvScanTimeoutMs(5GB) ≥ 45min` 且 `< 60min`；`computeR2DownloadBudgetMs(5GB) ≥ 43min` 且 `< 60min`；上传预算同规则（新增断言）。
- 触发阈值：>6.68GB 扫描、>6.91GB 下载封顶 60min。
- 租约：`MEDIA_UPLOAD_LEASE_TTL_MS == 60min`（**现有 `tests/backend/media-upload-lease-contract.test.mjs` 硬断言 2min，必须同步更新**）。
- 常量/文档断言：`MEDIA_WORKER_MAX_RUNTIME_MS == 4h`、`MEDIA_TRANSCODE_BUDGET_MS == 120min`、`MEDIA_WORKER_DISK_MARGIN_BYTES == 16GB`、compose `stop_grace_period: 30m`、ClamAV `cpus: 0.5`、临时卷 ≥48GB（读文件匹配）。
- 崩溃残留：cleanup 循环残留扫描用例（构造 >24h 残留文件 → 被删除；<24h 在途文件 → 保留）。

### 需集成/运维验证（单独清单，不作为 `pnpm check` 门禁）

- **2MB/s 实际吞吐下，5GB 下载与扫描在各自预算内成功完成**（审核 P0-2）：以限速模拟 COS/clamd 验证，替代原"<60min"恒真断言。
- 5GB 全链路（下载→扫描→转码→上传）在 4h 内完成；记录各阶段耗时与 120min 转码预算的达标率。
- 目标机型基准：5GB/1080p30 fixture 在 1.75 CPU 上的转码耗时（审核 P2-1）。
- 临时卷峰值：并发 app 流式 5GB + Worker 5GB 时峰值占用实测 ≤48GB 卷。

## 9. 非目标（另行评审）

- 转码中途磁盘复查（P2-2 增强）。
- Worker 横向扩容、并发 1 调整、监控指标。
- 5GB 级真实 fixture 的 CI 常驻集成（成本高，仅验收/发布窗口执行）。
