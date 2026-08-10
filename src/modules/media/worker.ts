import { execFile as execFileCallback, spawn } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  statfs,
} from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { and, asc, eq, gte, isNull, lte, or } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import {
  mediaAsset,
  mediaJob,
  systemAlert,
  workerHeartbeat,
} from '@/config/db/schema';
import { getUuid } from '@/lib/hash';

import { cleanupAssignmentMedia as defaultAssignmentMediaCleanup } from './assignment-upload';
import { assertWorkerClamAvClean, createClamAvFileScanner } from './clamav';
import {
  assertKeyBucketClass,
  mediaJobManifestObjectKey,
  mediaJobSegmentObjectKey,
} from './keys';
import { cleanupDeletedMediaAssets } from './management-service';
import { parseHlsSegmentNames, readVerifiedHlsManifest } from './manifest';
import {
  assertAutomaticRetryAllowed,
  computeMediaJobRetryDelayMs,
  MEDIA_MAX_JOB_ATTEMPTS,
} from './policy';
import {
  downloadR2Object,
  r2ObjectStore,
  type R2ObjectHeadResult,
  type R2ObjectStore,
} from './r2';
import { buildFfmpegArgs, validateTranscodeInput } from './transcode';
import {
  assertFfprobeVideo,
  type ClamAvScanner,
  type FfprobeResult,
} from './validation';

const execFile = promisify(execFileCallback);

export const MEDIA_WORKER_CONCURRENCY = 1;
export const MEDIA_WORKER_LEASE_TTL_MS = 2 * 60 * 1000;
export const MEDIA_WORKER_HEARTBEAT_INTERVAL_MS = 30 * 1000;
export const MEDIA_WORKER_HEARTBEAT_STALE_MS =
  3 * MEDIA_WORKER_HEARTBEAT_INTERVAL_MS;
// 单任务总 deadline 4h（media-worker-size-budget-v1 §3.4）；转码独立预算 120min，
// ffmpeg 阶段超时 = min(deadline 剩余, MEDIA_TRANSCODE_BUDGET_MS)。
export const MEDIA_WORKER_MAX_RUNTIME_MS = 4 * 60 * 60 * 1000;
export const MEDIA_TRANSCODE_BUDGET_MS = 120 * 60 * 1000;
export const MEDIA_WORKER_POLL_INTERVAL_MS = 3 * 1000;
export const MEDIA_WORKER_DISK_MARGIN_BYTES = 16 * 1024 * 1024 * 1024;

const MEDIA_WORKER_JOB_KINDS = ['transcode', 'video-scan'] as const;
type MediaWorkerJobKind = (typeof MEDIA_WORKER_JOB_KINDS)[number];

type ProbeJson = {
  streams?: Array<{
    codec_type?: string;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
    r_frame_rate?: string;
  }>;
  format?: { duration?: string; format_name?: string };
};

type WorkerError = Error & { code?: string };

function workerError(code: string, message: string): WorkerError {
  const error = new Error(message) as WorkerError;
  error.code = code;
  return error;
}

function nowOrCurrent(now?: Date) {
  const value = now || new Date();
  if (!Number.isFinite(value.getTime())) {
    throw workerError('MEDIA_WORKER_TIME_INVALID', 'Worker 时间无效');
  }
  return value;
}

function errorCode(error: unknown) {
  const code = (error as WorkerError | null)?.code;
  const normalizedCode = typeof code === 'string' ? code.trim() : '';
  return isStableWorkerError(error) ? normalizedCode : 'MEDIA_TRANSCODE_FAILED';
}

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : '媒体转码失败';
  return (
    message.replaceAll(/\s+/g, ' ').trim().slice(0, 2000) || '媒体转码失败'
  );
}

function isLeaseCoordinationError(error: unknown) {
  const code = (error as WorkerError | null)?.code;
  return code === 'MEDIA_LEASE_REQUIRED' || code === 'MEDIA_STATE_CONFLICT';
}

function isStableWorkerError(error: unknown): error is WorkerError & {
  code: string;
} {
  const code = (error as WorkerError | null)?.code;
  return (
    typeof code === 'string' &&
    /^MEDIA_[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(code.trim()) &&
    code.trim().length <= 100
  );
}

function isWorkerJobKind(value: unknown): value is MediaWorkerJobKind {
  return (
    typeof value === 'string' &&
    MEDIA_WORKER_JOB_KINDS.includes(value as MediaWorkerJobKind)
  );
}

function normalizedMime(value: unknown) {
  return typeof value === 'string'
    ? value.split(';', 1)[0].trim().toLowerCase()
    : '';
}

function assertWorkerSourceKey(input: {
  asset: any;
  job: any;
}): MediaWorkerJobKind {
  if (!isWorkerJobKind(input.job.kind)) {
    throw workerError(
      'MEDIA_JOB_KIND_UNSUPPORTED',
      '媒体任务类型不受 Worker 支持'
    );
  }
  if (input.asset.bucketClass !== 'private-business') {
    throw workerError(
      'MEDIA_SOURCE_BUCKET_INVALID',
      '媒体源文件必须位于私有业务 Bucket'
    );
  }
  if (typeof input.asset.sourceKey !== 'string') {
    throw workerError('MEDIA_SOURCE_KEY_INVALID', '媒体源文件对象 Key 无效');
  }

  try {
    assertKeyBucketClass(input.asset.sourceKey, 'private-business');
  } catch {
    throw workerError('MEDIA_SOURCE_KEY_INVALID', '媒体源文件对象 Key 无效');
  }

  const parts = input.asset.sourceKey.split('/');
  const originalName = parts.at(-1) || '';
  const isManagedSource =
    parts.length === 4 &&
    parts[0] === 'media' &&
    parts[1] === 'source' &&
    parts[2] === input.asset.id &&
    /^original\.[a-z0-9]+$/.test(originalName);
  const isAssignmentSource =
    parts.length === 4 &&
    parts[0] === 'assignment-media' &&
    typeof input.asset.ownerUserId === 'string' &&
    parts[1] === input.asset.ownerUserId &&
    parts[2] === input.asset.id &&
    /^original\.[a-z0-9]+$/.test(originalName);

  if (input.job.kind === 'transcode' && !isManagedSource) {
    throw workerError(
      'MEDIA_JOB_SOURCE_MISMATCH',
      '转码任务只能读取管理媒体源对象'
    );
  }
  if (input.job.kind === 'video-scan' && !isAssignmentSource) {
    throw workerError(
      'MEDIA_JOB_SOURCE_MISMATCH',
      '视频扫描任务只能读取作业媒体源对象'
    );
  }
  return input.job.kind;
}

async function readWorkerSourceHead(input: {
  objectStore: WorkerObjectStore;
  bucketClass: 'private-business';
  key: string;
  signal?: AbortSignal;
}) {
  if (input.objectStore.headObjectInfo) {
    return {
      metadataAvailable: true,
      details: await input.objectStore.headObjectInfo({
        bucketClass: input.bucketClass,
        key: input.key,
        signal: input.signal,
      }),
    };
  }
  return {
    metadataAvailable: false,
    details: {
      exists: await input.objectStore.headObject({
        bucketClass: input.bucketClass,
        key: input.key,
        signal: input.signal,
      }),
      sizeBytes: null,
      contentType: null,
    } satisfies R2ObjectHeadResult,
  };
}

function assertWorkerSourceHead(input: {
  asset: any;
  head: R2ObjectHeadResult;
  metadataAvailable: boolean;
}) {
  if (!input.head.exists) {
    throw workerError('MEDIA_HLS_OBJECT_MISSING', '媒体源文件对象不存在');
  }
  if (!input.metadataAvailable) return;
  if (
    !Number.isSafeInteger(input.head.sizeBytes) ||
    (input.head.sizeBytes as number) < 0
  ) {
    throw workerError('MEDIA_SOURCE_METADATA_INVALID', '媒体源对象大小无效');
  }
  if (
    input.asset.sizeBytes !== null &&
    input.asset.sizeBytes !== undefined &&
    (!Number.isSafeInteger(input.asset.sizeBytes) || input.asset.sizeBytes < 0)
  ) {
    throw workerError('MEDIA_SOURCE_METADATA_INVALID', '媒体资产大小无效');
  }
  if (
    Number.isSafeInteger(input.asset.sizeBytes) &&
    Number(input.asset.sizeBytes) !== input.head.sizeBytes
  ) {
    throw workerError('MEDIA_SOURCE_SIZE_MISMATCH', '媒体源对象大小已变化');
  }
  const expectedMime = normalizedMime(input.asset.mimeType);
  const actualMime = normalizedMime(input.head.contentType);
  if (expectedMime && actualMime && expectedMime !== actualMime) {
    throw workerError(
      'MEDIA_SOURCE_CONTENT_TYPE_MISMATCH',
      '媒体源对象 Content-Type 与资产不一致'
    );
  }
}

export async function assertMediaWorkerDiskSpace(input: {
  directory: string;
  sourceSizeBytes?: number | null;
}) {
  const sourceSizeBytes = input.sourceSizeBytes;
  if (
    typeof sourceSizeBytes !== 'number' ||
    !Number.isSafeInteger(sourceSizeBytes) ||
    sourceSizeBytes < 0
  ) {
    throw workerError('MEDIA_DISK_SPACE_UNAVAILABLE', '媒体源对象大小无效');
  }
  try {
    const filesystem = await statfs(input.directory);
    const availableBytes = Number(filesystem.bavail) * Number(filesystem.bsize);
    const requiredBytes = sourceSizeBytes + MEDIA_WORKER_DISK_MARGIN_BYTES;
    if (
      !Number.isSafeInteger(availableBytes) ||
      availableBytes < requiredBytes
    ) {
      throw workerError(
        'MEDIA_DISK_SPACE_UNAVAILABLE',
        '媒体 Worker 磁盘空间不足'
      );
    }
  } catch (error) {
    if ((error as WorkerError)?.code === 'MEDIA_DISK_SPACE_UNAVAILABLE') {
      throw error;
    }
    throw workerError(
      'MEDIA_DISK_SPACE_UNAVAILABLE',
      '无法检查媒体 Worker 磁盘空间'
    );
  }
}

async function assertDownloadedSource(input: {
  filePath: string;
  assetSizeBytes?: number | null;
  headSizeBytes?: number | null;
}) {
  let fileStat;
  try {
    fileStat = await stat(input.filePath);
  } catch {
    throw workerError('MEDIA_DOWNLOAD_INCOMPLETE', '媒体源文件下载未完成');
  }
  const expectedSizes: number[] = [];
  for (const value of [input.headSizeBytes, input.assetSizeBytes]) {
    if (
      typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= 0
    ) {
      expectedSizes.push(value);
    }
  }
  if (expectedSizes.some((expected) => expected !== fileStat.size)) {
    throw workerError('MEDIA_SOURCE_SIZE_MISMATCH', '媒体源文件下载大小不一致');
  }
  return fileStat;
}

async function runWorkerStage<T>(input: {
  code: string;
  message: string;
  action: () => Promise<T>;
}) {
  try {
    return await input.action();
  } catch (error) {
    if (isStableWorkerError(error)) throw error;
    throw workerError(input.code, `${input.message}：${errorMessage(error)}`);
  }
}

async function runWithWorkerDeadline<T>(input: {
  timeoutMs: number;
  action: (signal: AbortSignal, deadlineAt: number) => Promise<T>;
}) {
  if (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 1) {
    throw workerError('MEDIA_WORKER_TIMEOUT', '媒体任务超时时间无效');
  }
  const controller = new AbortController();
  const deadlineAt = Date.now() + input.timeoutMs;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, input.timeoutMs);
  timer.unref?.();
  try {
    const result = await input.action(controller.signal, deadlineAt);
    if (timedOut) throw workerError('MEDIA_WORKER_TIMEOUT', '媒体任务超时');
    return result;
  } catch (error) {
    if (timedOut || (error as WorkerError)?.code === 'MEDIA_WORKER_TIMEOUT') {
      throw workerError('MEDIA_WORKER_TIMEOUT', '媒体任务超时');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function parseProbeRate(value?: string) {
  if (!value || value === '0/0') return null;
  const [numerator, denominator] = value.split('/').map(Number);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  if (denominator === 0) return null;
  const rate = numerator / denominator;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

export async function probeVideoSource(
  filePath: string,
  signal?: AbortSignal
): Promise<FfprobeResult> {
  let stdout: string;
  try {
    ({ stdout } = await execFile(
      envConfigs.media_ffprobe_path,
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=codec_type,width,height,avg_frame_rate,r_frame_rate:format=duration,format_name',
        '-of',
        'json',
        filePath,
      ],
      { signal }
    ));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (signal?.aborted || code === 'ABORT_ERR') {
      throw workerError('MEDIA_WORKER_TIMEOUT', '媒体任务超时');
    }
    if (code === 'ENOENT' || code === 'EACCES' || code === 'EPERM') {
      throw workerError('MEDIA_FFPROBE_UNAVAILABLE', '视频检测服务暂不可用');
    }
    throw workerError('MEDIA_VIDEO_STREAM_MISSING', '文件不包含有效视频流');
  }
  try {
    const parsed = JSON.parse(stdout) as ProbeJson;
    const stream = parsed.streams?.find(
      (candidate) => candidate.codec_type === 'video'
    );
    const sourceWidth = stream?.width;
    const sourceHeight = stream?.height;
    const validWidth =
      typeof sourceWidth === 'number' &&
      Number.isInteger(sourceWidth) &&
      sourceWidth > 0
        ? sourceWidth
        : null;
    const validHeight =
      typeof sourceHeight === 'number' &&
      Number.isInteger(sourceHeight) &&
      sourceHeight > 0
        ? sourceHeight
        : null;
    const result: FfprobeResult = {
      hasVideoStream: Boolean(stream),
      durationSeconds: Number(parsed.format?.duration),
      container: parsed.format?.format_name || '',
      sourceWidth: validWidth,
      sourceHeight: validHeight,
      sourceFps: parseProbeRate(stream?.avg_frame_rate || stream?.r_frame_rate),
    };
    assertFfprobeVideo(result);
    return result;
  } catch (error) {
    if ((error as WorkerError)?.code) {
      throw error;
    }
    throw workerError('MEDIA_FFPROBE_UNAVAILABLE', '视频检测服务返回无效结果');
  }
}

export type ClaimedMediaJob = {
  job: any;
  asset: any;
};

export async function upsertMediaWorkerHeartbeat(input: {
  workerId: string;
  now?: Date;
  metadata?: Record<string, unknown>;
}) {
  const now = nowOrCurrent(input.now);
  const workerId = input.workerId.trim();
  if (!workerId) throw workerError('MEDIA_WORKER_ID_INVALID', 'Worker ID 无效');

  const metadataJson = input.metadata
    ? JSON.stringify(input.metadata).slice(0, 2000)
    : null;
  await db()
    .insert(workerHeartbeat)
    .values({
      workerName: 'media-worker',
      workerId,
      lastSeenAt: now,
      metadataJson,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: workerHeartbeat.workerName,
      set: { workerId, lastSeenAt: now, metadataJson, updatedAt: now },
    });
}

export async function claimNextMediaJob(input: {
  workerId: string;
  now?: Date;
}): Promise<ClaimedMediaJob | null> {
  const now = nowOrCurrent(input.now);
  const workerId = input.workerId.trim();
  if (!workerId) throw workerError('MEDIA_WORKER_ID_INVALID', 'Worker ID 无效');

  return db().transaction(async (tx: any) => {
    const [candidate] = await tx
      .select({ job: mediaJob, asset: mediaAsset })
      .from(mediaJob)
      .innerJoin(mediaAsset, eq(mediaJob.assetId, mediaAsset.id))
      .where(
        and(
          eq(mediaAsset.kind, 'video'),
          eq(mediaAsset.status, 'processing'),
          isNull(mediaAsset.deletedAt),
          or(
            and(
              eq(mediaJob.status, 'pending'),
              or(
                isNull(mediaJob.nextAttemptAt),
                lte(mediaJob.nextAttemptAt, now)
              )
            ),
            and(
              eq(mediaJob.status, 'running'),
              lte(mediaJob.leaseExpiresAt, now)
            )
          ),
          lte(mediaJob.attempts, MEDIA_MAX_JOB_ATTEMPTS)
        )
      )
      .orderBy(asc(mediaJob.createdAt), asc(mediaJob.id))
      .limit(1)
      .for('update', { of: mediaJob, skipLocked: true });

    if (!candidate) return null;
    const currentAttempts = Number(candidate.job.attempts || 0);
    if (currentAttempts >= MEDIA_MAX_JOB_ATTEMPTS) {
      const [failedJob] = await tx
        .update(mediaJob)
        .set({
          status: 'failed',
          leaseOwner: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
          errorCode: 'MEDIA_RETRY_EXHAUSTED',
          errorMessage: '媒体任务自动重试次数已耗尽',
          finishedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(mediaJob.id, candidate.job.id),
            eq(mediaJob.status, candidate.job.status)
          )
        )
        .returning({ id: mediaJob.id });
      if (!failedJob) {
        throw workerError('MEDIA_STATE_CONFLICT', '媒体任务状态已变化');
      }
      const [failedAsset] = await tx
        .update(mediaAsset)
        .set({
          status: 'failed',
          manifestKey: null,
          errorCode: 'MEDIA_RETRY_EXHAUSTED',
          errorMessage: '媒体任务自动重试次数已耗尽',
          updatedAt: now,
        })
        .where(
          and(
            eq(mediaAsset.id, candidate.asset.id),
            eq(mediaAsset.status, 'processing'),
            isNull(mediaAsset.deletedAt)
          )
        )
        .returning({ id: mediaAsset.id });
      if (!failedAsset) {
        throw workerError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');
      }
      await tx.insert(systemAlert).values({
        id: getUuid(),
        type: 'media_failure',
        severity: 'critical',
        status: 'open',
        message: `媒体任务 ${candidate.job.id} 重试次数已耗尽`.slice(0, 2000),
        detectedAt: now,
        resolvedBy: null,
        resolvedAt: null,
      });
      return null;
    }
    const attempts = currentAttempts + 1;
    const leaseExpiresAt = new Date(now.getTime() + MEDIA_WORKER_LEASE_TTL_MS);
    const [job] = await tx
      .update(mediaJob)
      .set({
        status: 'running',
        attempts,
        leaseOwner: workerId,
        leaseExpiresAt,
        nextAttemptAt: null,
        errorCode: null,
        errorMessage: null,
        startedAt: now,
        finishedAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(mediaJob.id, candidate.job.id),
          or(
            eq(mediaJob.status, 'pending'),
            and(
              eq(mediaJob.status, 'running'),
              lte(mediaJob.leaseExpiresAt, now)
            )
          )
        )
      )
      .returning();
    if (!job) return null;
    const [asset] = await tx
      .update(mediaAsset)
      .set({
        manifestKey: null,
        errorCode: null,
        errorMessage: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(mediaAsset.id, candidate.asset.id),
          eq(mediaAsset.status, 'processing'),
          isNull(mediaAsset.deletedAt)
        )
      )
      .returning();
    if (!asset) {
      throw workerError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');
    }
    return { job, asset };
  });
}

export async function renewMediaJobLease(input: {
  jobId: string;
  workerId: string;
  now?: Date;
}) {
  const now = nowOrCurrent(input.now);
  const leaseExpiresAt = new Date(now.getTime() + MEDIA_WORKER_LEASE_TTL_MS);
  const [job] = await db()
    .update(mediaJob)
    .set({ leaseExpiresAt, updatedAt: now })
    .where(
      and(
        eq(mediaJob.id, input.jobId),
        eq(mediaJob.status, 'running'),
        eq(mediaJob.leaseOwner, input.workerId),
        gte(mediaJob.leaseExpiresAt, now)
      )
    )
    .returning();
  if (!job) throw workerError('MEDIA_LEASE_REQUIRED', '媒体任务租约已失效');
  return job;
}

export type FfmpegRunner = (input: {
  ffmpegPath: string;
  args: string[];
  timeoutMs: number;
  signal?: AbortSignal;
}) => Promise<void>;

export const runFfmpeg: FfmpegRunner = ({
  ffmpegPath,
  args,
  timeoutMs,
  signal,
}) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      ffmpegPath,
      ['-hide_banner', '-loglevel', 'error', ...args],
      {
        stdio: ['ignore', 'ignore', 'pipe'],
      }
    );
    let stderr = '';
    let settled = false;

    const finish = (handler: () => void) => {
      if (settled) return;
      settled = true;
      handler();
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      clear();
      child.kill('SIGKILL');
      finish(() => reject(workerError('MEDIA_WORKER_TIMEOUT', '媒体任务超时')));
    };

    timer = setTimeout(() => {
      clear();
      child.kill('SIGKILL');
      finish(() =>
        reject(workerError('MEDIA_TRANSCODE_TIMEOUT', '媒体转码超时'))
      );
    }, timeoutMs);
    timer.unref?.();
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-4000);
    });
    child.once('error', (error) => {
      clear();
      finish(() =>
        reject(workerError('MEDIA_TRANSCODE_FAILED', error.message))
      );
    });
    child.once('exit', (code, signal) => {
      clear();
      if (code === 0) return finish(() => resolve());
      finish(() =>
        reject(
          workerError(
            signal === 'SIGKILL'
              ? 'MEDIA_TRANSCODE_TIMEOUT'
              : 'MEDIA_TRANSCODE_FAILED',
            stderr || `FFmpeg 退出状态 ${code ?? signal ?? 'unknown'}`
          )
        )
      );
    });
  });

type WorkerObjectStore = Pick<
  R2ObjectStore,
  'putObject' | 'deleteObject' | 'headObject' | 'readObjectText'
> & {
  headObjectInfo?: R2ObjectStore['headObjectInfo'];
};

async function cleanupUploadedHlsObjects(
  objectStore: WorkerObjectStore,
  keys: string[]
) {
  const results = await Promise.allSettled(
    keys.map((key) =>
      objectStore.deleteObject({ bucketClass: 'private-business', key })
    )
  );
  const failedCount = results.filter(
    (result) => result.status === 'rejected'
  ).length;
  return { failedCount, total: keys.length };
}

async function recordHlsCleanupFailure(input: {
  assetId: string;
  jobId: string;
  attempt: number;
  failedCount: number;
  total: number;
  cause: unknown;
  now: Date;
}) {
  const summary =
    `HLS 补偿删除失败：任务 ${input.jobId}（资产 ${input.assetId}，attempt ${input.attempt}）${input.failedCount}/${input.total} 个对象未删除`.slice(
      0,
      2000
    );
  try {
    await db().insert(systemAlert).values({
      id: getUuid(),
      type: 'media_cleanup_failure',
      severity: 'warning',
      status: 'open',
      message: summary,
      detectedAt: input.now,
      resolvedBy: null,
      resolvedAt: null,
    });
  } catch (alertError) {
    // Alerting must never mask the primary task failure or stop the loop.
    console.error(
      JSON.stringify({
        code: 'MEDIA_HLS_CLEANUP_ALERT_FAILED',
        message: errorMessage(alertError),
        jobId: input.jobId,
        assetId: input.assetId,
      })
    );
  }
  console.error(
    JSON.stringify({
      code: 'MEDIA_HLS_CLEANUP_FAILED',
      message: summary,
      cause: errorMessage(input.cause),
      jobId: input.jobId,
      assetId: input.assetId,
      attempt: input.attempt,
    })
  );
}

async function uploadHlsOutput(
  objectStore: WorkerObjectStore,
  assetId: string,
  jobId: string,
  attempt: number,
  sourceKey: string,
  outputDir: string,
  signal?: AbortSignal
) {
  const entries = await readdir(outputDir, { withFileTypes: true });
  const manifestEntry = entries.find(
    (entry) => entry.isFile() && entry.name === 'index.m3u8'
  );
  if (!manifestEntry) {
    throw workerError('MEDIA_HLS_OUTPUT_INVALID', 'HLS 输出不完整');
  }
  const manifest = await readFile(join(outputDir, manifestEntry.name), 'utf8');
  let segmentNames: string[];
  try {
    segmentNames = parseHlsSegmentNames(manifest).sort();
  } catch (error) {
    throw workerError(
      (error as WorkerError)?.code || 'MEDIA_HLS_OUTPUT_INVALID',
      errorMessage(error)
    );
  }
  const outputSegmentNames = new Set(
    entries
      .filter(
        (entry) => entry.isFile() && /^segment-\d{5}\.ts$/.test(entry.name)
      )
      .map((entry) => entry.name)
  );
  if (
    segmentNames.some((segmentName) => !outputSegmentNames.has(segmentName))
  ) {
    throw workerError(
      'MEDIA_HLS_OUTPUT_INVALID',
      'HLS 输出缺少 manifest 引用的分片'
    );
  }

  const uploadedKeys: string[] = [];
  try {
    const manifestKey = mediaJobManifestObjectKey(assetId, jobId, attempt);
    for (const segmentName of segmentNames) {
      const key = mediaJobSegmentObjectKey(manifestKey, segmentName);
      uploadedKeys.push(key);
      await objectStore.putObject({
        bucketClass: 'private-business',
        key,
        filePath: join(outputDir, segmentName),
        contentType: 'video/mp2t',
        signal,
      });
    }
    uploadedKeys.push(manifestKey);
    await objectStore.putObject({
      bucketClass: 'private-business',
      key: manifestKey,
      filePath: join(outputDir, 'index.m3u8'),
      contentType: 'application/vnd.apple.mpegurl',
      signal,
    });
    await readVerifiedHlsManifest({
      assetId,
      sourceKey,
      manifestKey,
      objectStore,
      signal,
    });
    return { manifestKey, uploadedKeys };
  } catch (error) {
    // HLS 远端确认失败与补偿删除失败必须分别记录：任务保留确认失败的
    // 原始错误，补偿删除失败单独写告警和日志，绝不掩盖主错误。
    const cleanup = await cleanupUploadedHlsObjects(objectStore, uploadedKeys);
    if (cleanup.failedCount > 0) {
      await recordHlsCleanupFailure({
        assetId,
        jobId,
        attempt,
        failedCount: cleanup.failedCount,
        total: cleanup.total,
        cause: error,
        now: new Date(),
      });
    }
    throw error;
  }
}

async function completeMediaJob(input: {
  jobId: string;
  assetId: string;
  workerId: string;
  manifestKey: string | null;
  durationSeconds?: number | null;
  now: Date;
}) {
  return db().transaction(async (tx: any) => {
    const [asset] = await tx
      .update(mediaAsset)
      .set({
        status: 'ready',
        manifestKey: input.manifestKey,
        ...(input.durationSeconds === undefined
          ? {}
          : { durationSeconds: input.durationSeconds }),
        errorCode: null,
        errorMessage: null,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mediaAsset.id, input.assetId),
          eq(mediaAsset.status, 'processing'),
          isNull(mediaAsset.deletedAt)
        )
      )
      .returning();
    if (!asset) throw workerError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');

    const [job] = await tx
      .update(mediaJob)
      .set({
        status: 'succeeded',
        leaseOwner: null,
        leaseExpiresAt: null,
        finishedAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mediaJob.id, input.jobId),
          eq(mediaJob.assetId, input.assetId),
          eq(mediaJob.status, 'running'),
          eq(mediaJob.leaseOwner, input.workerId),
          gte(mediaJob.leaseExpiresAt, input.now)
        )
      )
      .returning();
    if (!job) throw workerError('MEDIA_STATE_CONFLICT', '媒体任务状态已变化');
    return { asset, job };
  });
}

async function failMediaJob(input: {
  job: any;
  asset: any;
  workerId: string;
  error: unknown;
  now: Date;
}) {
  const code = errorCode(input.error);
  const message = errorMessage(input.error);
  const finalFailure = Number(input.job.attempts) >= MEDIA_MAX_JOB_ATTEMPTS;
  // Worker 中断（SIGTERM/部署/任务超时中止）不算管线瞬时故障：任务必须允许
  // 其他 Worker 立即接管（既有接管契约），不进入指数退避。
  const retryDelayMs =
    code === 'MEDIA_WORKER_TIMEOUT'
      ? 0
      : computeMediaJobRetryDelayMs(Number(input.job.attempts));

  await db().transaction(async (tx: any) => {
    const [job] = await tx
      .update(mediaJob)
      .set({
        status: finalFailure ? 'failed' : 'pending',
        leaseOwner: null,
        leaseExpiresAt: null,
        nextAttemptAt: finalFailure
          ? null
          : new Date(input.now.getTime() + retryDelayMs),
        errorCode: code,
        errorMessage: message,
        finishedAt: finalFailure ? input.now : null,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mediaJob.id, input.job.id),
          eq(mediaJob.status, 'running'),
          eq(mediaJob.leaseOwner, input.workerId),
          gte(mediaJob.leaseExpiresAt, input.now)
        )
      )
      .returning();
    if (!job) throw workerError('MEDIA_STATE_CONFLICT', '媒体任务状态已变化');

    const [asset] = await tx
      .update(mediaAsset)
      .set({
        status: finalFailure ? 'failed' : 'processing',
        manifestKey: null,
        errorCode: code,
        errorMessage: message,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mediaAsset.id, input.asset.id),
          eq(mediaAsset.status, 'processing'),
          isNull(mediaAsset.deletedAt)
        )
      )
      .returning({ id: mediaAsset.id });
    if (!asset) throw workerError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');

    if (finalFailure) {
      await tx.insert(systemAlert).values({
        id: getUuid(),
        type: 'media_failure',
        severity: 'critical',
        status: 'open',
        message: `媒体任务 ${input.job.id} 失败：${code}`.slice(0, 2000),
        detectedAt: input.now,
        resolvedBy: null,
        resolvedAt: null,
      });
    } else {
      assertAutomaticRetryAllowed(Number(input.job.attempts));
    }
  });
}

export type ProcessMediaWorkerInput = {
  workerId: string;
  now?: Date;
  objectStore?: WorkerObjectStore;
  downloadObject?: typeof downloadR2Object;
  probeVideoSource?: typeof probeVideoSource;
  clamav?: ClamAvScanner;
  ffmpegRunner?: FfmpegRunner;
  createWorkDir?: (assetId: string) => Promise<string>;
  checkDiskSpace?: (input: {
    directory: string;
    sourceSizeBytes?: number | null;
  }) => Promise<void>;
  maxRuntimeMs?: number;
  /** Worker-level signal (e.g. SIGTERM). Aborts the in-flight task so child
   *  processes stop and the lease is released for takeover. */
  signal?: AbortSignal;
};

async function createMediaWorkDir(assetId: string) {
  await mkdir(envConfigs.media_temp_dir, { recursive: true });
  return mkdtemp(join(envConfigs.media_temp_dir, `worker-${assetId}-`));
}

export async function processNextMediaJob(input: ProcessMediaWorkerInput) {
  const now = nowOrCurrent(input.now);
  const claimed = await claimNextMediaJob({ workerId: input.workerId, now });
  if (!claimed) return false;

  const objectStore = input.objectStore || r2ObjectStore;
  const downloadObject = input.downloadObject || downloadR2Object;
  const probeVideo = input.probeVideoSource || probeVideoSource;
  const clamav = input.clamav || createClamAvFileScanner();
  const ffmpegRunner = input.ffmpegRunner || runFfmpeg;
  const createWorkDir = input.createWorkDir || createMediaWorkDir;
  const checkDiskSpace = input.checkDiskSpace || assertMediaWorkerDiskSpace;
  let workDir: string | null = null;
  let uploadedKeys: string[] = [];
  let leaseError: unknown = null;
  let leaseTimer: ReturnType<typeof setInterval> | null = null;
  try {
    await runWithWorkerDeadline({
      timeoutMs: input.maxRuntimeMs ?? MEDIA_WORKER_MAX_RUNTIME_MS,
      action: async (signal, deadlineAt) => {
        const taskController = new AbortController();
        const abortTask = () => taskController.abort();
        if (signal.aborted) {
          abortTask();
        } else {
          signal.addEventListener('abort', abortTask, { once: true });
        }
        if (input.signal?.aborted) {
          abortTask();
        } else {
          input.signal?.addEventListener('abort', abortTask, {
            once: true,
          });
        }
        const taskSignal = taskController.signal;
        try {
          const jobKind = assertWorkerSourceKey(claimed);
          workDir = await runWorkerStage({
            code: 'MEDIA_TEMP_STORAGE_UNAVAILABLE',
            message: '媒体 Worker 临时目录不可用',
            action: () => createWorkDir(claimed.asset.id),
          });
          const sourcePath = join(workDir, 'source.bin');
          const outputDir = join(workDir, 'hls');

          leaseTimer = setInterval(() => {
            void Promise.all([
              upsertMediaWorkerHeartbeat({
                workerId: input.workerId,
                metadata: {
                  concurrency: MEDIA_WORKER_CONCURRENCY,
                  busy: true,
                  jobId: claimed.job.id,
                },
              }),
              renewMediaJobLease({
                jobId: claimed.job.id,
                workerId: input.workerId,
              }),
            ]).catch((error) => {
              leaseError ||= error;
              // 租约丢失/接管时必须停止本地子进程并释放当前 generation。
              taskController.abort();
            });
          }, MEDIA_WORKER_HEARTBEAT_INTERVAL_MS);
          leaseTimer.unref?.();

          const assertLease = () => {
            if (leaseError) throw leaseError;
            if (taskSignal.aborted) {
              throw workerError('MEDIA_WORKER_TIMEOUT', '媒体任务超时');
            }
          };

          const sourceHead = await runWorkerStage({
            code: 'MEDIA_STORAGE_UNAVAILABLE',
            message: '媒体源对象 HEAD 失败',
            action: () =>
              readWorkerSourceHead({
                objectStore,
                bucketClass: 'private-business',
                key: claimed.asset.sourceKey,
                signal: taskSignal,
              }),
          });
          assertWorkerSourceHead({
            asset: claimed.asset,
            head: sourceHead.details,
            metadataAvailable: sourceHead.metadataAvailable,
          });
          assertLease();

          const sourceSizeBytes =
            sourceHead.details.sizeBytes ?? claimed.asset.sizeBytes;
          await runWorkerStage({
            code: 'MEDIA_DISK_SPACE_UNAVAILABLE',
            message: '媒体 Worker 磁盘空间检查失败',
            action: () =>
              checkDiskSpace({
                directory: workDir as string,
                sourceSizeBytes,
              }),
          });
          assertLease();

          await runWorkerStage({
            code: 'MEDIA_STORAGE_UNAVAILABLE',
            message: '媒体源文件下载失败',
            action: () =>
              downloadObject({
                bucketClass: 'private-business',
                key: claimed.asset.sourceKey,
                filePath: sourcePath,
                expectedSizeBytes: sourceSizeBytes,
                signal: taskSignal,
              }),
          });
          await assertDownloadedSource({
            filePath: sourcePath,
            assetSizeBytes: claimed.asset.sizeBytes,
            headSizeBytes: sourceHead.details.sizeBytes,
          });
          assertLease();

          const scanResult = await runWorkerStage({
            code: 'MEDIA_SCAN_UNAVAILABLE',
            message: '媒体文件安全扫描失败',
            action: () => clamav.scan(sourcePath, taskSignal),
          });
          assertWorkerClamAvClean(scanResult);
          assertLease();

          const probe = await runWorkerStage({
            code: 'MEDIA_FFPROBE_UNAVAILABLE',
            message: '视频 FFprobe 检查失败',
            action: () => probeVideo(sourcePath, taskSignal),
          });
          assertFfprobeVideo(probe);
          if (jobKind === 'transcode') {
            validateTranscodeInput({
              kind: claimed.asset.kind,
              durationSeconds: probe.durationSeconds,
              sourceWidth: probe.sourceWidth,
              sourceHeight: probe.sourceHeight,
              sourceFps: probe.sourceFps,
            });
          }
          assertLease();

          const durationSeconds = Math.floor(probe.durationSeconds);
          if (jobKind === 'video-scan') {
            await completeMediaJob({
              jobId: claimed.job.id,
              assetId: claimed.asset.id,
              workerId: input.workerId,
              manifestKey: null,
              durationSeconds,
              now: new Date(),
            });
            return;
          }

          await mkdir(outputDir, { recursive: true });
          const remainingRuntimeMs = Math.max(1, deadlineAt - Date.now());
          const transcodeTimeoutMs = Math.min(
            remainingRuntimeMs,
            MEDIA_TRANSCODE_BUDGET_MS
          );
          await runWorkerStage({
            code: 'MEDIA_TRANSCODE_FAILED',
            message: '媒体 FFmpeg 转码失败',
            action: () =>
              ffmpegRunner({
                ffmpegPath: envConfigs.media_ffmpeg_path,
                args: buildFfmpegArgs({
                  inputPath: sourcePath,
                  outputDir,
                  assetId: claimed.asset.id,
                  sourceWidth: probe.sourceWidth,
                  sourceHeight: probe.sourceHeight,
                  sourceFps: probe.sourceFps,
                }),
                timeoutMs: transcodeTimeoutMs,
                signal: taskSignal,
              }),
          });
          assertLease();
          await renewMediaJobLease({
            jobId: claimed.job.id,
            workerId: input.workerId,
          });

          const output = await uploadHlsOutput(
            objectStore,
            claimed.asset.id,
            claimed.job.id,
            Number(claimed.job.attempts),
            claimed.asset.sourceKey,
            outputDir,
            taskSignal
          );
          uploadedKeys = output.uploadedKeys;
          assertLease();
          await completeMediaJob({
            jobId: claimed.job.id,
            assetId: claimed.asset.id,
            workerId: input.workerId,
            manifestKey: output.manifestKey,
            durationSeconds,
            now: new Date(),
          });
        } finally {
          signal.removeEventListener('abort', abortTask);
          input.signal?.removeEventListener('abort', abortTask);
        }
      },
    });
  } catch (error) {
    if (uploadedKeys.length > 0) {
      const cleanup = await cleanupUploadedHlsObjects(
        objectStore,
        uploadedKeys
      );
      if (cleanup.failedCount > 0) {
        await recordHlsCleanupFailure({
          assetId: claimed.asset.id,
          jobId: claimed.job.id,
          attempt: Number(claimed.job.attempts),
          failedCount: cleanup.failedCount,
          total: cleanup.total,
          cause: error,
          now: new Date(),
        });
      }
    }
    try {
      await failMediaJob({
        job: claimed.job,
        asset: claimed.asset,
        workerId: input.workerId,
        error,
        now: new Date(),
      });
    } catch (failureError) {
      if (!isLeaseCoordinationError(failureError)) {
        throw failureError;
      }
    }
  } finally {
    if (leaseTimer) clearInterval(leaseTimer);
    if (workDir) {
      try {
        await rm(workDir, { recursive: true, force: true });
      } catch (error) {
        console.error(
          JSON.stringify({
            code: 'MEDIA_TEMP_CLEANUP_FAILED',
            message: errorMessage(error),
            assetId: claimed.asset.id,
            jobId: claimed.job.id,
          })
        );
      }
    }
  }
  return true;
}

export const MEDIA_WORKER_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

// 崩溃残留清理（media-worker-size-budget-v1 §5）：SIGKILL/OOM 后
// `worker-{assetId}-*` 目录与 multipart 临时文件（`upload-*.tmp`）可能残留，
// 每日 cleanup 仅按命名规则删除超过 24h 的条目，避免误删在途文件；
// 临时卷可用空间低于 21GB 门槛（与磁盘校验共用语义）写 system_alert。
export const MEDIA_TEMP_RESIDUE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const MEDIA_TEMP_DISK_ALERT_THRESHOLD_BYTES = 21 * 1024 * 1024 * 1024;

const WORKER_TEMP_DIR_NAME = /^worker-[^-]+-.+$/;
const MULTIPART_TEMP_FILE_NAME = /^upload-[0-9a-f-]{36}\.tmp$/i;

async function reportMediaTempDiskPressure(input: {
  tempDir: string;
  availableBytes: number;
  thresholdBytes: number;
}) {
  await db()
    .insert(systemAlert)
    .values({
      id: getUuid(),
      type: 'capacity_threshold',
      severity: 'warning',
      status: 'open',
      message:
        `媒体临时卷可用空间不足：${input.tempDir} 剩余 ${input.availableBytes} 字节，` +
        `低于 ${input.thresholdBytes} 字节门槛`.slice(0, 2000),
      detectedAt: new Date(),
      resolvedBy: null,
      resolvedAt: null,
    });
}

async function readTempDiskAvailableBytes(directory: string) {
  const filesystem = await statfs(directory);
  const availableBytes = Number(filesystem.bavail) * Number(filesystem.bsize);
  return Number.isSafeInteger(availableBytes) ? availableBytes : null;
}

export async function cleanupMediaTempResidue(input: {
  now?: Date;
  tempDir?: string;
  onError?: (error: unknown) => void;
  /** Injectable for tests: replaces the statfs disk check. */
  readDiskSpace?: (directory: string) => Promise<number | null>;
  /** Injectable for tests: replaces the system_alert write. */
  reportDiskPressure?: (input: {
    tempDir: string;
    availableBytes: number;
    thresholdBytes: number;
  }) => Promise<void>;
}) {
  const now = input.now || new Date();
  const tempDir = (input.tempDir || envConfigs.media_temp_dir).trim();
  const errors: unknown[] = [];
  const report = (error: unknown) => {
    errors.push(error);
    input.onError?.(error);
  };
  if (!tempDir) {
    report(new Error('媒体临时目录未配置'));
    return { errors };
  }
  let entries;
  try {
    entries = await readdir(tempDir, { withFileTypes: true });
  } catch (error) {
    report(error);
    return { errors };
  }
  const cutoffMs = now.getTime() - MEDIA_TEMP_RESIDUE_MAX_AGE_MS;
  for (const entry of entries) {
    const isWorkerDir =
      entry.isDirectory() && WORKER_TEMP_DIR_NAME.test(entry.name);
    const isUploadTmp =
      entry.isFile() && MULTIPART_TEMP_FILE_NAME.test(entry.name);
    if (!isWorkerDir && !isUploadTmp) continue;
    try {
      const fileStat = await stat(join(tempDir, entry.name));
      if (fileStat.mtimeMs <= cutoffMs) {
        await rm(join(tempDir, entry.name), { recursive: true, force: true });
      }
    } catch (error) {
      report(error);
    }
  }
  try {
    const readDiskSpace = input.readDiskSpace || readTempDiskAvailableBytes;
    const availableBytes = await readDiskSpace(tempDir);
    if (
      availableBytes !== null &&
      availableBytes < MEDIA_TEMP_DISK_ALERT_THRESHOLD_BYTES
    ) {
      const reportDiskPressure =
        input.reportDiskPressure || reportMediaTempDiskPressure;
      await reportDiskPressure({
        tempDir,
        availableBytes,
        thresholdBytes: MEDIA_TEMP_DISK_ALERT_THRESHOLD_BYTES,
      });
    }
  } catch (error) {
    report(error);
  }
  return { errors };
}

async function defaultMediaCleanup(input: { now: Date }) {
  const [assignmentResult, managementResult, tempResult] = await Promise.all([
    defaultAssignmentMediaCleanup(input),
    cleanupDeletedMediaAssets(input),
    cleanupMediaTempResidue(input),
  ]);
  return {
    errors: [
      ...(assignmentResult.errors || []),
      ...(managementResult.errors || []),
      ...(tempResult.errors || []),
    ],
  };
}

export async function runMediaWorker(input?: {
  workerId?: string;
  pollIntervalMs?: number;
  cleanupIntervalMs?: number;
  /** Injectable for tests: replaces the DB-backed job poller. */
  processNextJob?: (input: {
    workerId: string;
    signal?: AbortSignal;
  }) => Promise<boolean>;
  /** Injectable for tests: replaces the DB-backed heartbeat write. */
  upsertHeartbeat?: (input: {
    workerId: string;
    metadata?: Record<string, unknown>;
  }) => Promise<unknown>;
  /** Injectable for tests: replaces the assignment-media cleanup task. */
  runCleanup?: (input: { now: Date }) => Promise<unknown>;
  signal?: AbortSignal;
}) {
  const workerId =
    input?.workerId?.trim() || `${process.pid}-${getUuid().slice(0, 8)}`;
  const pollIntervalMs = input?.pollIntervalMs ?? MEDIA_WORKER_POLL_INTERVAL_MS;
  const cleanupIntervalMs =
    input?.cleanupIntervalMs ?? MEDIA_WORKER_CLEANUP_INTERVAL_MS;
  const processNextJob =
    input?.processNextJob ??
    (({ workerId: nextWorkerId, signal: nextSignal }) =>
      processNextMediaJob({ workerId: nextWorkerId, signal: nextSignal }));
  const upsertHeartbeat =
    input?.upsertHeartbeat ??
    ((heartbeatInput: {
      workerId: string;
      metadata?: Record<string, unknown>;
    }) =>
      upsertMediaWorkerHeartbeat({
        workerId: heartbeatInput.workerId,
        metadata: heartbeatInput.metadata || {
          concurrency: MEDIA_WORKER_CONCURRENCY,
        },
      }));
  const signal = input?.signal;
  let lastHeartbeat = 0;
  let lastCleanup = 0;

  while (!signal?.aborted) {
    const now = Date.now();
    if (now - lastHeartbeat >= MEDIA_WORKER_HEARTBEAT_INTERVAL_MS) {
      await upsertHeartbeat({
        workerId,
        metadata: {
          concurrency: MEDIA_WORKER_CONCURRENCY,
          loopAt: now,
        },
      });
      lastHeartbeat = now;
    }
    // Frozen spec §14: expire stale upload sessions and remove unreferenced
    // assignment media at least once a day, without external cron.
    if (now - lastCleanup >= cleanupIntervalMs) {
      const runCleanup = input?.runCleanup ?? defaultMediaCleanup;
      try {
        const result = (await runCleanup({ now: new Date(now) })) as {
          errors?: unknown[];
        } | null;
        if (result?.errors?.length) {
          console.error(
            JSON.stringify({
              code: 'MEDIA_CLEANUP_PARTIAL_FAILURE',
              message: '作业媒体清理出现部分失败',
              errorCount: result.errors.length,
            })
          );
        }
      } catch (error) {
        console.error(
          JSON.stringify({
            code: 'MEDIA_CLEANUP_FAILED',
            message:
              error instanceof Error ? error.message : '作业媒体清理失败',
          })
        );
      }
      lastCleanup = now;
    }
    try {
      const processed = await processNextJob({ workerId, signal });
      if (!processed) {
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      }
    } catch (error) {
      // 单个媒体任务的异常不得结束 Worker 消费循环（spec §11.1）：
      // 记录后继续发送 heartbeat 并领取下一个任务。
      console.error(
        JSON.stringify({
          code: 'MEDIA_WORKER_TASK_FAILED',
          message: error instanceof Error ? error.message : '媒体任务处理失败',
          workerId,
        })
      );
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }
}

export type MediaWorkerHealth = {
  ok: boolean;
  reason?: string;
};

function defaultProcessAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function readMediaWorkerHeartbeat() {
  const [row] = await db()
    .select({
      lastSeenAt: workerHeartbeat.lastSeenAt,
      metadataJson: workerHeartbeat.metadataJson,
    })
    .from(workerHeartbeat)
    .where(eq(workerHeartbeat.workerName, 'media-worker'))
    .limit(1);
  return row ?? null;
}

/**
 * Media Worker 健康检查：必须同时证明进程存活和 heartbeat 在阈值内更新，
 * 仅检查 PID 存在不算健康（spec §11.1）。
 */
export async function checkMediaWorkerHealth(input?: {
  now?: Date;
  heartbeatStaleMs?: number;
  isProcessAlive?: (pid: number) => boolean;
  readHeartbeat?: () => Promise<{
    lastSeenAt: Date;
    metadataJson: string | null;
  } | null>;
}): Promise<MediaWorkerHealth> {
  const now = nowOrCurrent(input?.now);
  const staleMs = input?.heartbeatStaleMs ?? MEDIA_WORKER_HEARTBEAT_STALE_MS;
  const isProcessAlive = input?.isProcessAlive ?? defaultProcessAlive;
  if (!isProcessAlive(1)) {
    return { ok: false, reason: 'MEDIA_WORKER_PROCESS_NOT_ALIVE' };
  }
  const heartbeat = await (input?.readHeartbeat ?? readMediaWorkerHeartbeat)();
  if (!heartbeat) {
    return { ok: false, reason: 'MEDIA_WORKER_HEARTBEAT_MISSING' };
  }
  const lastSeenAt =
    heartbeat.lastSeenAt instanceof Date
      ? heartbeat.lastSeenAt.getTime()
      : new Date(heartbeat.lastSeenAt).getTime();
  if (!Number.isFinite(lastSeenAt) || now.getTime() - lastSeenAt > staleMs) {
    return { ok: false, reason: 'MEDIA_WORKER_HEARTBEAT_STALE' };
  }
  let metadata: Record<string, unknown> | null = null;
  if (typeof heartbeat.metadataJson === 'string') {
    try {
      metadata = JSON.parse(heartbeat.metadataJson) as Record<string, unknown>;
    } catch {
      metadata = null;
    }
  }
  // 消费循环失效检测：空闲轮询时 loopAt 必须在阈值内推进；任务在途时
  // 由任务内 heartbeat（busy=true）证明 Worker 仍存活。
  if (metadata && metadata.busy !== true) {
    const loopAt = Number(metadata.loopAt);
    if (Number.isFinite(loopAt) && now.getTime() - loopAt > staleMs) {
      return { ok: false, reason: 'MEDIA_WORKER_LOOP_STALE' };
    }
  }
  return { ok: true };
}
