/**
 * 媒体处理超时与播放有效期契约（docs/specs/media-processing-timeout-ttl-v1.md）。
 *
 * 宽松配置：HLS 分片签名有效期覆盖最长视频；ClamAV 扫描与 R2 下载按大小
 * 给预算（保守速率 + 余量 + 安全上限），不再被固定 30s 硬超时杀死；
 * 上传上限见 docs/specs/media-upload-limits-v2.md（管理端视频 5GB、作业媒体 100 个/1GB）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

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

  // 500MB：2MB/s ≈ 250s + 120s 余量 = 370s
  const fiveHundredMb = computeClamAvScanTimeoutMs(500 * MB);
  assert.ok(
    fiveHundredMb >= 370_000,
    `500MB scan budget must be >= 370s, got ${fiveHundredMb}`
  );
  assert.ok(fiveHundredMb < MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS);

  // 5GB：2MB/s ≈ 2560s + 120s 余量，必须低于 60min 安全上限
  const fiveGb = computeClamAvScanTimeoutMs(5 * GB);
  assert.ok(
    fiveGb < MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS,
    `5GB scan budget must stay under the 60min cap, got ${fiveGb}`
  );

  // 超大文件封顶在安全上限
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

  // 500MB：5MB/s ≈ 100s + 60s 余量 = 160s
  const fiveHundredMb = computeR2DownloadBudgetMs(500 * MB);
  assert.ok(
    fiveHundredMb >= 160_000,
    `500MB download budget must be >= 160s, got ${fiveHundredMb}`
  );
  assert.ok(fiveHundredMb < R2_DOWNLOAD_BUDGET_CAP_MS);

  // 超大文件封顶在安全上限
  assert.equal(computeR2DownloadBudgetMs(100 * GB), R2_DOWNLOAD_BUDGET_CAP_MS);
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
