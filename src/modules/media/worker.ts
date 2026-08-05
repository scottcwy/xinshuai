import { execFile as execFileCallback, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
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
import { mediaJobManifestObjectKey, mediaJobSegmentObjectKey } from './keys';
import { cleanupDeletedMediaAssets } from './management-service';
import { parseHlsSegmentNames, readVerifiedHlsManifest } from './manifest';
import { assertAutomaticRetryAllowed, MEDIA_MAX_JOB_ATTEMPTS } from './policy';
import { downloadR2Object, r2ObjectStore, type R2ObjectStore } from './r2';
import { buildFfmpegArgs, validateTranscodeInput } from './transcode';
import { assertFfprobeVideo, type FfprobeResult } from './validation';

const execFile = promisify(execFileCallback);

export const MEDIA_WORKER_CONCURRENCY = 1;
export const MEDIA_WORKER_LEASE_TTL_MS = 2 * 60 * 1000;
export const MEDIA_WORKER_HEARTBEAT_INTERVAL_MS = 30 * 1000;
export const MEDIA_WORKER_MAX_RUNTIME_MS = 2 * 60 * 60 * 1000;
export const MEDIA_WORKER_POLL_INTERVAL_MS = 3 * 1000;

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
  return typeof code === 'string' && code.trim()
    ? code.trim().slice(0, 100)
    : 'MEDIA_TRANSCODE_FAILED';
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

function parseProbeRate(value?: string) {
  if (!value || value === '0/0') return null;
  const [numerator, denominator] = value.split('/').map(Number);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  if (denominator === 0) return null;
  const rate = numerator / denominator;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

export async function probeVideoSource(
  filePath: string
): Promise<FfprobeResult> {
  let stdout: string;
  try {
    ({ stdout } = await execFile(envConfigs.media_ffprobe_path, [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_type,width,height,avg_frame_rate,r_frame_rate:format=duration,format_name',
      '-of',
      'json',
      filePath,
    ]));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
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
            eq(mediaJob.status, 'pending'),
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
}) => Promise<void>;

export const runFfmpeg: FfmpegRunner = ({ ffmpegPath, args, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      ffmpegPath,
      ['-hide_banner', '-loglevel', 'error', ...args],
      {
        stdio: ['ignore', 'ignore', 'pipe'],
      }
    );
    let stderr = '';

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(workerError('MEDIA_TRANSCODE_TIMEOUT', '媒体转码超时'));
    }, timeoutMs);
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-4000);
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(workerError('MEDIA_TRANSCODE_FAILED', error.message));
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      reject(
        workerError(
          signal === 'SIGKILL'
            ? 'MEDIA_TRANSCODE_TIMEOUT'
            : 'MEDIA_TRANSCODE_FAILED',
          stderr || `FFmpeg 退出状态 ${code ?? signal ?? 'unknown'}`
        )
      );
    });
  });

type WorkerObjectStore = Pick<
  R2ObjectStore,
  'putObject' | 'deleteObject' | 'headObject' | 'readObjectText'
>;

async function cleanupUploadedHlsObjects(
  objectStore: WorkerObjectStore,
  keys: string[],
  cause: unknown
) {
  const results = await Promise.allSettled(
    keys.map((key) =>
      objectStore.deleteObject({ bucketClass: 'private-business', key })
    )
  );
  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length > 0) {
    throw workerError(
      'MEDIA_HLS_CLEANUP_FAILED',
      `HLS 失败补偿未完成（${failed.length}/${keys.length}）：${errorMessage(cause)}`
    );
  }
}

async function uploadHlsOutput(
  objectStore: WorkerObjectStore,
  assetId: string,
  jobId: string,
  attempt: number,
  sourceKey: string,
  outputDir: string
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

  const manifestKey = mediaManifestObjectKey(assetId, attemptId);
  const segmentKeys = segmentNames.map((segmentName) =>
    mediaSegmentObjectKey(assetId, segmentName, attemptId)
  );
  const expectedKeys = [...segmentKeys, manifestKey];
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
      });
    }
    uploadedKeys.push(manifestKey);
    await objectStore.putObject({
      bucketClass: 'private-business',
      key: manifestKey,
      filePath: join(outputDir, 'index.m3u8'),
      contentType: 'application/vnd.apple.mpegurl',
    });
    await readVerifiedHlsManifest({
      assetId,
      sourceKey,
      manifestKey,
      objectStore,
    });
    return { manifestKey, uploadedKeys };
  } catch (error) {
    await cleanupUploadedHlsObjects(objectStore, uploadedKeys, error);
    throw error;
  }
}

async function completeMediaJob(input: {
  jobId: string;
  assetId: string;
  workerId: string;
  manifestKey: string;
  now: Date;
}) {
  return db().transaction(async (tx: any) => {
    const [asset] = await tx
      .update(mediaAsset)
      .set({
        status: 'ready',
        manifestKey: input.manifestKey,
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

  await db().transaction(async (tx: any) => {
    const [job] = await tx
      .update(mediaJob)
      .set({
        status: finalFailure ? 'failed' : 'pending',
        leaseOwner: null,
        leaseExpiresAt: null,
        errorCode: code,
        errorMessage: message,
        finishedAt: finalFailure ? input.now : null,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mediaJob.id, input.job.id),
          eq(mediaJob.status, 'running'),
          eq(mediaJob.leaseOwner, input.workerId)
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
  ffmpegRunner?: FfmpegRunner;
  createWorkDir?: (assetId: string) => Promise<string>;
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
  const ffmpegRunner = input.ffmpegRunner || runFfmpeg;
  const createWorkDir = input.createWorkDir || createMediaWorkDir;
  let workDir: string | null = null;
  let uploadedKeys: string[] = [];
  let leaseError: unknown = null;
  let leaseTimer: ReturnType<typeof setInterval> | null = null;
  try {
    workDir = await createWorkDir(claimed.asset.id);
    const sourcePath = join(workDir, 'source.bin');
    const outputDir = join(workDir, 'hls');
    leaseTimer = setInterval(() => {
      void Promise.all([
        upsertMediaWorkerHeartbeat({
          workerId: input.workerId,
          metadata: { concurrency: MEDIA_WORKER_CONCURRENCY },
        }),
        renewMediaJobLease({
          jobId: claimed.job.id,
          workerId: input.workerId,
        }),
      ]).catch((error) => {
        leaseError ||= error;
      });
    }, MEDIA_WORKER_HEARTBEAT_INTERVAL_MS);
    leaseTimer.unref?.();
    await mkdir(outputDir, { recursive: true });
    const sourceExists = await objectStore.headObject({
      bucketClass: 'private-business',
      key: claimed.asset.sourceKey,
    });
    if (!sourceExists) {
      throw workerError('MEDIA_HLS_OBJECT_MISSING', '媒体源文件对象不存在');
    }
    await downloadObject({
      bucketClass: 'private-business',
      key: claimed.asset.sourceKey,
      filePath: sourcePath,
    });
    const probe = await probeVideo(sourcePath);
    validateTranscodeInput({
      kind: claimed.asset.kind,
      durationSeconds: probe.durationSeconds,
      sourceWidth: probe.sourceWidth,
      sourceHeight: probe.sourceHeight,
      sourceFps: probe.sourceFps,
    });
    await ffmpegRunner({
      ffmpegPath: envConfigs.media_ffmpeg_path,
      args: buildFfmpegArgs({
        inputPath: sourcePath,
        outputDir,
        assetId: claimed.asset.id,
        sourceWidth: probe.sourceWidth,
        sourceHeight: probe.sourceHeight,
        sourceFps: probe.sourceFps,
      }),
      timeoutMs: MEDIA_WORKER_MAX_RUNTIME_MS,
    });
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
      outputDir
    );
    uploadedKeys = output.uploadedKeys;
    if (leaseError) throw leaseError;
    await completeMediaJob({
      jobId: claimed.job.id,
      assetId: claimed.asset.id,
      workerId: input.workerId,
      manifestKey: output.manifestKey,
      now: new Date(),
    });
  } catch (error) {
    let failure = error;
    if (uploadedKeys.length > 0) {
      try {
        await cleanupUploadedHlsObjects(objectStore, uploadedKeys, error);
      } catch (cleanupError) {
        failure = cleanupError;
      }
    }
    try {
      await failMediaJob({
        job: claimed.job,
        asset: claimed.asset,
        workerId: input.workerId,
        error: failure,
        now: new Date(),
      });
    } catch (failureError) {
      if (!isLeaseCoordinationError(failureError)) {
        throw failureError;
      }
    }
    if ((failure as WorkerError)?.code === 'MEDIA_HLS_CLEANUP_FAILED') {
      throw failure;
    }
  } finally {
    if (leaseTimer) clearInterval(leaseTimer);
    if (workDir) await rm(workDir, { recursive: true, force: true });
  }
  return true;
}

export const MEDIA_WORKER_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

async function defaultMediaCleanup(input: { now: Date }) {
  const [assignmentResult, managementResult] = await Promise.all([
    defaultAssignmentMediaCleanup(input),
    cleanupDeletedMediaAssets(input),
  ]);
  return {
    errors: [
      ...(assignmentResult.errors || []),
      ...(managementResult.errors || []),
    ],
  };
}

export async function runMediaWorker(input?: {
  workerId?: string;
  pollIntervalMs?: number;
  cleanupIntervalMs?: number;
  /** Injectable for tests: replaces the DB-backed job poller. */
  processNextJob?: (input: { workerId: string }) => Promise<boolean>;
  /** Injectable for tests: replaces the DB-backed heartbeat write. */
  upsertHeartbeat?: (input: { workerId: string }) => Promise<unknown>;
  /** Injectable for tests: replaces the assignment-media cleanup task. */
  runCleanup?: (input: { now: Date }) => Promise<unknown>;
  signal?: AbortSignal;
}) {
  const workerId =
    input?.workerId?.trim() || `${process.pid}-${getUuid().slice(0, 8)}`;
  const pollIntervalMs = input?.pollIntervalMs ?? MEDIA_WORKER_POLL_INTERVAL_MS;
  const cleanupIntervalMs =
    input?.cleanupIntervalMs ?? MEDIA_WORKER_CLEANUP_INTERVAL_MS;
  const processNextJob = input?.processNextJob ?? processNextMediaJob;
  const upsertHeartbeat =
    input?.upsertHeartbeat ??
    ((heartbeatInput: { workerId: string }) =>
      upsertMediaWorkerHeartbeat({
        workerId: heartbeatInput.workerId,
        metadata: { concurrency: MEDIA_WORKER_CONCURRENCY },
      }));
  const signal = input?.signal;
  let lastHeartbeat = 0;
  let lastCleanup = 0;

  while (!signal?.aborted) {
    const now = Date.now();
    if (now - lastHeartbeat >= MEDIA_WORKER_HEARTBEAT_INTERVAL_MS) {
      await upsertHeartbeat({ workerId });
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
    const processed = await processNextJob({ workerId });
    if (!processed) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }
}
