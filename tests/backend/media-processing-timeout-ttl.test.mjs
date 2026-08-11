/**
 * 媒体处理超时与播放有效期契约（docs/specs/media-processing-timeout-ttl-v1.md，
 * 数值按 docs/specs/media-worker-size-budget-v1.md 更新）。
 *
 * 宽松配置：HLS 分片签名有效期覆盖最长视频；ClamAV 扫描、R2 下载与 R2 上传按大小
 * 给预算（最坏 2MB/s 速率 + 余量 + 安全上限），不再被固定 30s 硬超时杀死；
 * Worker 单任务最长 4h、转码独立 120min、磁盘余量 16GB；
 * 上传上限见 docs/specs/media-upload-limits-v2.md（管理端视频 5GB、作业媒体 100 个/1GB）。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const MB = 1024 * 1024;
const GB = 1024 * MB;

test('HLS segment URL TTL covers the longest playable video', async () => {
  const { HLS_SEGMENT_URL_TTL_SECONDS } =
    await import('../../src/modules/media/manifest.ts');
  const { MEDIA_WORKER_MAX_RUNTIME_MS } =
    await import('../../src/modules/media/worker.ts');
  assert.ok(
    HLS_SEGMENT_URL_TTL_SECONDS >= 24 * 60 * 60,
    `segment TTL must be >= 24h, got ${HLS_SEGMENT_URL_TTL_SECONDS}s`
  );
  assert.ok(
    HLS_SEGMENT_URL_TTL_SECONDS >= MEDIA_WORKER_MAX_RUNTIME_MS / 1000,
    'segment TTL must cover the worker max runtime'
  );
});

test('ClamAV scan budget is size-aware and generous', async () => {
  const {
    computeClamAvScanTimeoutMs,
    MEDIA_CLAMAV_FILE_SCAN_TIMEOUT_MS,
    MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS,
  } = await import('../../src/modules/media/clamav.ts');

  // 小文件/未知大小：不低于基础预算（宽松下限 30s）
  assert.equal(
    computeClamAvScanTimeoutMs(null),
    MEDIA_CLAMAV_FILE_SCAN_TIMEOUT_MS
  );
  assert.equal(
    computeClamAvScanTimeoutMs(0),
    MEDIA_CLAMAV_FILE_SCAN_TIMEOUT_MS
  );
  assert.equal(
    computeClamAvScanTimeoutMs(1024),
    MEDIA_CLAMAV_FILE_SCAN_TIMEOUT_MS
  );

  // 500MB：2MB/s ≈ 250s + 120s 余量 = 370s（≥310s）
  const fiveHundredMb = computeClamAvScanTimeoutMs(500 * MB);
  assert.ok(
    fiveHundredMb >= 370_000,
    `500MB scan budget must be >= 370s, got ${fiveHundredMb}`
  );
  assert.ok(fiveHundredMb < MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS);

  // 5GB：2MB/s ≈ 2560s + 120s 余量 = 44.7min，必须低于 60min 安全上限
  const fiveGb = computeClamAvScanTimeoutMs(5 * GB);
  assert.ok(
    fiveGb < MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS,
    `5GB scan budget must stay under the 60min cap, got ${fiveGb}`
  );

  // 触发封顶：>6.80GB（精确 6.796875GiB：3600s - 120s 余量 × 2MB/s）。
  // 注：spec §3.1 写 ">6.68GB"，按 120s 余量 + 60min cap 公式实际为 >6.80GB，
  // 公式为准（6.68GB 需 180s 余量才成立，属 spec 笔误）。
  assert.ok(
    computeClamAvScanTimeoutMs(6.79 * GB) < MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS
  );
  assert.equal(
    computeClamAvScanTimeoutMs(6.8 * GB),
    MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS
  );
  assert.equal(
    computeClamAvScanTimeoutMs(100 * GB),
    MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS
  );
});

test('R2 download budget is size-aware and generous', async () => {
  const {
    computeR2DownloadBudgetMs,
    R2_REQUEST_TIMEOUT_MS,
    R2_DOWNLOAD_UNKNOWN_SIZE_BUDGET_MS,
    R2_DOWNLOAD_BUDGET_CAP_MS,
  } = await import('../../src/modules/media/r2.ts');

  // 小文件：不低于基础预算
  assert.equal(
    computeR2DownloadBudgetMs(null),
    R2_DOWNLOAD_UNKNOWN_SIZE_BUDGET_MS
  );
  assert.equal(
    computeR2DownloadBudgetMs(4),
    Math.max(R2_REQUEST_TIMEOUT_MS, R2_DOWNLOAD_UNKNOWN_SIZE_BUDGET_MS)
  );

  // 500MB：2MB/s ≈ 250s + 60s 余量 = 310s
  const fiveHundredMb = computeR2DownloadBudgetMs(500 * MB);
  assert.ok(
    fiveHundredMb >= 310_000,
    `500MB download budget must be >= 310s, got ${fiveHundredMb}`
  );
  assert.ok(fiveHundredMb < R2_DOWNLOAD_BUDGET_CAP_MS);

  // 5GB：2MB/s ≈ 2560s + 60s = 43.7min < 60min
  assert.ok(
    computeR2DownloadBudgetMs(5 * GB) < R2_DOWNLOAD_BUDGET_CAP_MS,
    '5GB download budget must stay under the 60min cap'
  );

  // 触发封顶：>6.91GB（精确 6.9140625GiB：3600s - 60s 余量 × 2MB/s）
  assert.ok(computeR2DownloadBudgetMs(6.9 * GB) < R2_DOWNLOAD_BUDGET_CAP_MS);
  assert.equal(computeR2DownloadBudgetMs(6.92 * GB), R2_DOWNLOAD_BUDGET_CAP_MS);
  assert.equal(computeR2DownloadBudgetMs(100 * GB), R2_DOWNLOAD_BUDGET_CAP_MS);
});

test('R2 upload budget is size-aware with a 30s floor and 60min cap', async () => {
  const {
    computeR2UploadBudgetMs,
    R2_UPLOAD_MIN_BUDGET_MS,
    R2_UPLOAD_BUDGET_CAP_MS,
  } = await import('../../src/modules/media/r2.ts');

  // 未知大小与小文件：30s 基础预算，不套用下载的 unknown-size 10min 分支
  assert.equal(computeR2UploadBudgetMs(null), R2_UPLOAD_MIN_BUDGET_MS);
  assert.equal(computeR2UploadBudgetMs(0), R2_UPLOAD_MIN_BUDGET_MS);
  assert.equal(computeR2UploadBudgetMs(1024), R2_UPLOAD_MIN_BUDGET_MS);
  // 估算 ≤30s 的文件（≤60MB @2MB/s）取 30s 基础预算
  assert.equal(computeR2UploadBudgetMs(60 * MB), R2_UPLOAD_MIN_BUDGET_MS);

  // 500MB：2MB/s ≈ 250s + 60s 余量 = 310s
  const fiveHundredMb = computeR2UploadBudgetMs(500 * MB);
  assert.ok(
    fiveHundredMb >= 310_000,
    `500MB upload budget must be >= 310s, got ${fiveHundredMb}`
  );
  assert.ok(fiveHundredMb < R2_UPLOAD_BUDGET_CAP_MS);

  // 5GB：2MB/s ≈ 2560s + 60s = 43.7min < 60min
  assert.ok(
    computeR2UploadBudgetMs(5 * GB) < R2_UPLOAD_BUDGET_CAP_MS,
    '5GB upload budget must stay under the 60min cap'
  );

  // 与下载同规则封顶：>6.91GB
  assert.ok(computeR2UploadBudgetMs(6.9 * GB) < R2_UPLOAD_BUDGET_CAP_MS);
  assert.equal(computeR2UploadBudgetMs(6.92 * GB), R2_UPLOAD_BUDGET_CAP_MS);
  assert.equal(computeR2UploadBudgetMs(100 * GB), R2_UPLOAD_BUDGET_CAP_MS);
});

test('worker budgets follow media-worker-size-budget-v1', async () => {
  const {
    MEDIA_WORKER_MAX_RUNTIME_MS,
    MEDIA_TRANSCODE_BUDGET_MS,
    MEDIA_WORKER_DISK_MARGIN_BYTES,
    MEDIA_TEMP_DISK_ALERT_THRESHOLD_BYTES,
  } = await import('../../src/modules/media/worker.ts');
  const { VIDEO_TEMP_SPACE_MARGIN_BYTES } =
    await import('../../src/modules/media/upload-service.ts');
  const { MEDIA_UPLOAD_LEASE_TTL_MS } =
    await import('../../src/modules/media/policy.ts');

  assert.equal(MEDIA_WORKER_MAX_RUNTIME_MS, 4 * 60 * 60 * 1000);
  assert.equal(MEDIA_TRANSCODE_BUDGET_MS, 120 * 60 * 1000);
  assert.equal(MEDIA_WORKER_DISK_MARGIN_BYTES, 16 * GB);
  assert.equal(VIDEO_TEMP_SPACE_MARGIN_BYTES, 16 * GB);
  // 21GB 门槛 = 最大视频 5GB + 16GB 余量，与磁盘校验共用语义
  assert.equal(MEDIA_TEMP_DISK_ALERT_THRESHOLD_BYTES, 21 * GB);
  assert.equal(MEDIA_UPLOAD_LEASE_TTL_MS, 60 * 60 * 1000);

  // 转码阶段超时 = min(deadline 剩余, 120min)
  const worker = await read('src/modules/media/worker.ts');
  assert.match(
    worker,
    /Math\.min\(\s*remainingRuntimeMs,\s*MEDIA_TRANSCODE_BUDGET_MS\s*\)/
  );
});

test('compose and deployment docs follow media-worker-size-budget-v1', async () => {
  const compose = await read('compose.prodlike.yml');
  const workerBlock = compose.slice(
    compose.indexOf('  media-worker:'),
    compose.indexOf('  caddy:')
  );
  assert.match(workerBlock, /stop_grace_period:\s*30m/);
  assert.doesNotMatch(workerBlock, /stop_grace_period:\s*2h/);

  const clamavBlock = compose.slice(
    compose.indexOf('  clamav:'),
    compose.indexOf('  migrate:')
  );
  assert.match(clamavBlock, /cpus:\s*0\.5/);

  const [api, media, deploy] = await Promise.all([
    read('docs/backend/API.md'),
    read('docs/backend/MEDIA.md'),
    read('docs/backend/DEPLOYMENT.md'),
  ]);
  assert.match(api, /加 16 GB/);
  assert.doesNotMatch(api, /加 8 GB/);
  assert.match(media, /单任务最长运行 4 小时/);
  assert.match(media, /转码阶段独立预算 120min/);
  assert.match(deploy, /不得小于 48 GB/);
  assert.match(deploy, /stop_grace_period: 30m/);
});

test('media upload limits follow media-upload-limits-v2', async () => {
  const { MEDIA_UPLOAD_LIMITS } =
    await import('../../src/modules/media/validation.ts');
  const { ADMIN_VIDEO_MAX_BYTES } =
    await import('../../src/modules/media/admin-video-upload.ts');
  const { ASSIGNMENT_MEDIA_TOTAL_BYTES, ASSIGNMENT_MEDIA_MAX_COUNT } =
    await import('../../src/modules/assignments/policy.ts');
  const {
    ASSIGNMENT_MEDIA_TOTAL_BYTES: CLIENT_TOTAL,
    ASSIGNMENT_MEDIA_MAX_COUNT: CLIENT_COUNT,
    ASSIGNMENT_VIDEO_READY_TIMEOUT_MS,
  } = await import('../../src/components/editor/media-upload.ts');
  assert.equal(MEDIA_UPLOAD_LIMITS.image, 50 * MB);
  assert.equal(MEDIA_UPLOAD_LIMITS.video, 5 * GB);
  assert.equal(ADMIN_VIDEO_MAX_BYTES, MEDIA_UPLOAD_LIMITS.video);
  assert.equal(ASSIGNMENT_MEDIA_TOTAL_BYTES, GB);
  assert.equal(ASSIGNMENT_MEDIA_MAX_COUNT, 100);
  assert.equal(CLIENT_TOTAL, GB);
  assert.equal(CLIENT_COUNT, 100);
  assert.ok(ASSIGNMENT_VIDEO_READY_TIMEOUT_MS >= 60 * 60 * 1000);
});
