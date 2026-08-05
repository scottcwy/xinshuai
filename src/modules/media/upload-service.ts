import { execFile as execFileCallback } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { promisify } from 'node:util';
import { and, count, eq, sql } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import { mediaAsset, mediaJob, mediaUploadRequest } from '@/config/db/schema';
import { getUuid } from '@/lib/hash';

import {
  attachmentObjectKey,
  mediaSourceObjectKey,
  publicAssetObjectKey,
} from './keys';
import {
  parseMultipartUpload,
  type MultipartBeforeFileInput,
  type MultipartUpload,
} from './multipart';
import { getPublicAssetUrl, r2ObjectStore, type R2ObjectStore } from './r2';
import { assertAttachmentPendingLimit } from './upload-requests';
import {
  assertAllowedUploadMime,
  assertClamAvClean,
  assertDetectedMime,
  assertFfprobeVideo,
  assertMediaTitle,
  assertUploadKind,
  assertUploadSize,
  type ClamAvScanner,
  type FfprobeInspector,
  type FfprobeResult,
} from './validation';

const execFile = promisify(execFileCallback);
const VIDEO_TEMP_SPACE_MARGIN_BYTES = 8 * 1024 * 1024 * 1024;
const ATTACHMENT_PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const ATTACHMENT_PENDING_LIMIT = 10;
const ATTACHMENT_PENDING_BYTES_LIMIT = 500 * 1024 * 1024;
const ATTACHMENT_RATE_WINDOW_MS = 60 * 60 * 1000;
const ATTACHMENT_RATE_LIMIT = 20;
const USER_IMAGE_COUNT_LIMIT = 100;
const USER_IMAGE_BYTES_LIMIT = 500 * 1024 * 1024;

type UploadServiceError = Error & { code: string };

function uploadError(code: string, message: string): UploadServiceError {
  const error = new Error(message) as UploadServiceError;
  error.code = code;
  return error;
}

function tempDirectory() {
  const configured = envConfigs.media_temp_dir.trim();
  if (!configured) {
    throw uploadError('MEDIA_TEMP_STORAGE_UNAVAILABLE', '临时目录未配置');
  }
  return configured;
}

function mimeExtension(mimeType: string) {
  const extensions: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  };
  return extensions[mimeType] || 'bin';
}

function toIso(value: Date | string | null | undefined) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return new Date(value).toISOString();
  return null;
}

export function bucketClassForUploadKind(
  kind: 'image' | 'video' | 'attachment'
) {
  return kind === 'image'
    ? ('public-assets' as const)
    : ('private-business' as const);
}

export function serializeAttachmentAsset(asset: any) {
  return {
    id: asset.id,
    originalName: asset.originalName,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    status: asset.status,
    pendingExpiresAt: toIso(asset.pendingExpiresAt),
  };
}

export function createUploadRequestHash(input: {
  kind: string;
  title?: string | null;
  filename: string;
  mimeType: string;
  sha256: string;
  sizeBytes: number;
}) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        input.kind,
        input.title || null,
        input.filename,
        input.mimeType,
        input.sha256,
        input.sizeBytes,
      ])
    )
    .digest('hex');
}

export function getRequestContentLength(request: Request) {
  const raw = request.headers.get('content-length');
  if (!raw?.trim()) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function createPreflightUploadRequestHash(input: {
  kind: string;
  filename: string;
  mimeType: string;
}) {
  return createHash('sha256')
    .update(
      JSON.stringify(['preflight', input.kind, input.filename, input.mimeType])
    )
    .digest('hex');
}

export function createClamAvScanner(config?: {
  host: string;
  port: number;
}): ClamAvScanner {
  return {
    async scan(filePath) {
      const host = config?.host ?? envConfigs.media_clamav_host.trim();
      const port =
        config?.port ?? Number.parseInt(envConfigs.media_clamav_port, 10);
      if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
        return { status: 'unavailable' };
      }

      try {
        const net = await import('node:net');
        const socket = await new Promise<import('node:net').Socket>(
          (resolve, reject) => {
            const candidate = net.createConnection({ host, port });
            const fail = (error: Error) => {
              candidate.destroy();
              reject(error);
            };
            candidate.once('connect', () => resolve(candidate));
            candidate.once('error', fail);
            candidate.once('timeout', () =>
              fail(new Error('ClamAV scan timeout'))
            );
            candidate.setTimeout(30_000);
          }
        );

        try {
          const response = new Promise<string>((resolve, reject) => {
            let value = '';
            socket.on('data', (chunk: Buffer) => {
              value += chunk.toString('utf8');
            });
            socket.once('end', () => resolve(value));
            socket.once('error', reject);
            socket.once('timeout', () =>
              reject(new Error('ClamAV scan timeout'))
            );
          });

          socket.write(Buffer.from('zINSTREAM\0'));
          for await (const chunk of createReadStream(filePath)) {
            const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            const header = Buffer.allocUnsafe(4);
            header.writeUInt32BE(data.length);
            if (!socket.write(header)) await once(socket, 'drain');
            if (!socket.write(data)) await once(socket, 'drain');
          }
          socket.write(Buffer.alloc(4));

          const normalized = (await response).replace(/\0+$/, '').trim();
          if (normalized.endsWith('OK')) return { status: 'clean' };
          if (normalized.includes('FOUND')) {
            const signature = normalized.match(/:\s*(.+)\s+FOUND$/)?.[1];
            return {
              status: 'infected' as const,
              signature,
            };
          }
          return { status: 'error' };
        } finally {
          socket.destroy();
        }
      } catch {
        return { status: 'unavailable' };
      }
    },
  };
}

function defaultFfprobeInspector(): FfprobeInspector {
  return {
    async inspect(filePath): Promise<FfprobeResult> {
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
          throw uploadError(
            'MEDIA_FFPROBE_UNAVAILABLE',
            '视频检测服务暂不可用'
          );
        }
        throw uploadError('MEDIA_VIDEO_STREAM_MISSING', '文件不包含有效视频流');
      }
      try {
        const parsed = JSON.parse(stdout) as {
          streams?: Array<{
            codec_type?: string;
            width?: number;
            height?: number;
            avg_frame_rate?: string;
            r_frame_rate?: string;
          }>;
          format?: { duration?: string; format_name?: string };
        };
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
        const parseRate = (value?: string) => {
          if (!value || value === '0/0') return null;
          const [numerator, denominator] = value.split('/').map(Number);
          if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
            return null;
          }
          if (denominator === 0) return null;
          const rate = numerator / denominator;
          return Number.isFinite(rate) && rate > 0 ? rate : null;
        };
        return {
          hasVideoStream: Boolean(stream),
          durationSeconds: Number(parsed.format?.duration),
          container: parsed.format?.format_name || '',
          sourceWidth: validWidth,
          sourceHeight: validHeight,
          sourceFps: parseRate(stream?.avg_frame_rate || stream?.r_frame_rate),
        };
      } catch {
        throw uploadError(
          'MEDIA_FFPROBE_UNAVAILABLE',
          '视频检测服务返回无效结果'
        );
      }
    },
  };
}

async function readHeader(filePath: string) {
  const { open } = await import('node:fs/promises');
  const handle = await open(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return header.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function assertVideoTempCapacity(
  tempDir: string,
  contentLength: number | null | undefined
) {
  if (
    contentLength === null ||
    contentLength === undefined ||
    !Number.isSafeInteger(contentLength) ||
    contentLength <= 0
  ) {
    throw uploadError(
      'MEDIA_SIZE_INVALID',
      '视频上传必须提供有效 Content-Length'
    );
  }
  try {
    const filesystem = await statfs(tempDir);
    const availableBytes = Number(filesystem.bavail) * Number(filesystem.bsize);
    if (
      !Number.isSafeInteger(availableBytes) ||
      availableBytes < contentLength + VIDEO_TEMP_SPACE_MARGIN_BYTES
    ) {
      throw uploadError(
        'MEDIA_TEMP_STORAGE_UNAVAILABLE',
        '媒体临时卷可用空间不足'
      );
    }
  } catch (error) {
    if (
      (error as { code?: string }).code === 'MEDIA_TEMP_STORAGE_UNAVAILABLE'
    ) {
      throw error;
    }
    throw uploadError('MEDIA_TEMP_STORAGE_UNAVAILABLE', '无法检查媒体临时卷');
  }
}

export async function assertVideoUploadPreflight(
  contentLength: number | null | undefined
) {
  await assertVideoTempCapacity(tempDirectory(), contentLength);
}

export type ParsedUpload = MultipartUpload;

export type MediaUploadInput = {
  actorId: string;
  endpointScope: 'admin-media-assets' | 'me-attachments' | 'me-images';
  kind: 'image' | 'video' | 'attachment';
  title?: string;
  parsed: ParsedUpload;
  contentLength?: number | null;
  uploadRequestId: string;
  now?: Date;
  clamav?: ClamAvScanner;
  ffprobe?: FfprobeInspector;
  objectStore?: R2ObjectStore;
};

export async function putObjectWithCompensation(
  objectStore: R2ObjectStore,
  input: Parameters<R2ObjectStore['putObject']>[0]
) {
  try {
    await objectStore.putObject(input);
  } catch (error) {
    // A provider may have committed an object before returning an error. The
    // deterministic key lets us make one best-effort cleanup attempt.
    await objectStore
      .deleteObject({ bucketClass: input.bucketClass, key: input.key })
      .catch(() => undefined);
    throw error;
  }
}

export async function assertUserImageStorageLimit(
  tx: any,
  actorId: string,
  sizeBytes: number
) {
  if (
    ['postgres', 'postgresql'].includes(
      envConfigs.database_provider.toLowerCase()
    )
  ) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`media-image-storage:${actorId}`}))`
    );
  }
  const [usage] = await tx
    .select({
      count: count(),
      totalBytes:
        sql<number>`coalesce(sum(${mediaAsset.sizeBytes}), 0)`.mapWith(Number),
    })
    .from(mediaAsset)
    .where(
      and(
        eq(mediaAsset.ownerUserId, actorId),
        eq(mediaAsset.kind, 'image'),
        sql`${mediaAsset.deletedAt} is null`
      )
    );
  if (
    Number(usage?.count || 0) + 1 > USER_IMAGE_COUNT_LIMIT ||
    Number(usage?.totalBytes || 0) + sizeBytes > USER_IMAGE_BYTES_LIMIT
  ) {
    throw uploadError('IMAGE_STORAGE_LIMIT', '用户图片已达到数量或容量上限');
  }
}

export async function validateAndUploadMedia(input: MediaUploadInput) {
  const now = input.now || new Date();
  assertUploadKind(input.kind);
  assertUploadSize(input.kind, input.parsed.file.sizeBytes);
  const declaredMime = assertAllowedUploadMime(
    input.kind,
    input.parsed.file.mimeType
  );
  const title =
    input.kind === 'attachment'
      ? input.parsed.file.filename
      : assertMediaTitle(input.title);

  const tempPath = input.parsed.file.tempPath;
  const tempDir = tempDirectory();
  if (input.kind === 'video') {
    await assertVideoTempCapacity(tempDir, input.contentLength);
  }

  const detectedMime = assertDetectedMime(
    await readHeader(tempPath),
    declaredMime
  );
  const scanner = input.clamav || createClamAvScanner();
  assertClamAvClean(await scanner.scan(tempPath));

  let durationSeconds: number | null = null;
  if (input.kind === 'video') {
    const inspector = input.ffprobe || defaultFfprobeInspector();
    const probe = await inspector.inspect(tempPath);
    assertFfprobeVideo(probe);
    durationSeconds = Math.floor(probe.durationSeconds);
  }

  const assetId = getUuid();
  const extension = mimeExtension(detectedMime);
  const objectKey =
    input.kind === 'image'
      ? publicAssetObjectKey('home', assetId, getUuid(), extension)
      : input.kind === 'attachment'
        ? attachmentObjectKey(input.actorId, assetId, extension)
        : mediaSourceObjectKey(assetId, extension);
  const bucketClass = bucketClassForUploadKind(input.kind);
  const objectStore = input.objectStore || r2ObjectStore;
  let objectUploaded = false;

  try {
    await putObjectWithCompensation(objectStore, {
      bucketClass,
      key: objectKey,
      filePath: tempPath,
      contentType: detectedMime,
    });
    objectUploaded = true;

    const result = await db().transaction(async (tx: any) => {
      if (input.kind === 'attachment') {
        await assertAttachmentPendingLimit(
          tx,
          input.actorId,
          input.parsed.file.sizeBytes,
          now
        );
      }
      if (input.kind === 'image' && input.endpointScope === 'me-images') {
        await assertUserImageStorageLimit(
          tx,
          input.actorId,
          input.parsed.file.sizeBytes
        );
      }
      const pendingExpiresAt =
        input.kind === 'attachment'
          ? new Date(now.getTime() + ATTACHMENT_PENDING_TTL_MS)
          : null;
      const [asset] = await tx
        .insert(mediaAsset)
        .values({
          id: assetId,
          kind: input.kind,
          bucketClass,
          title,
          sourceKey: objectKey,
          manifestKey: null,
          originalName: input.parsed.file.filename,
          mimeType: detectedMime,
          sha256: input.parsed.file.sha256,
          createdBy: input.actorId,
          ownerUserId:
            input.kind === 'attachment' || input.endpointScope === 'me-images'
              ? input.actorId
              : null,
          pendingExpiresAt,
          status: input.kind === 'video' ? 'processing' : 'ready',
          errorCode: null,
          errorMessage: null,
          durationSeconds,
          sizeBytes: input.parsed.file.sizeBytes,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!asset) throw uploadError('MEDIA_CREATE_FAILED', '媒体资产创建失败');

      let job = null;
      if (input.kind === 'video') {
        const [createdJob] = await tx
          .insert(mediaJob)
          .values({
            id: getUuid(),
            assetId,
            kind: 'transcode',
            status: 'pending',
            attempts: 0,
            leaseOwner: null,
            leaseExpiresAt: null,
            errorCode: null,
            errorMessage: null,
            startedAt: null,
            finishedAt: null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        if (!createdJob)
          throw uploadError('MEDIA_JOB_CREATE_FAILED', '媒体任务创建失败');
        job = createdJob;
      }
      const publicUrl =
        input.kind === 'image' ? getPublicAssetUrl(objectKey) : null;
      const responseData =
        input.kind === 'attachment'
          ? serializeAttachmentAsset(asset)
          : {
              asset: serializeMediaAsset(asset, publicUrl),
              job: serializeMediaJob(job),
            };
      const responseStatus = input.kind === 'video' ? 202 : 201;
      const [updatedUploadRequest] = await tx
        .update(mediaUploadRequest)
        .set({
          status: 'succeeded',
          responseStatus,
          responseJson: JSON.stringify(responseData),
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(mediaUploadRequest.id, input.uploadRequestId),
            eq(mediaUploadRequest.status, 'processing')
          )
        )
        .returning({ id: mediaUploadRequest.id });
      if (!updatedUploadRequest) {
        throw uploadError(
          'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
          '媒体上传请求状态已变化'
        );
      }
      return { asset, job, responseData, responseStatus };
    });
    return result;
  } catch (error) {
    if (objectUploaded) {
      await objectStore
        .deleteObject({ bucketClass, key: objectKey })
        .catch(() => undefined);
    }
    throw error;
  }
}

export function serializeMediaAsset(
  asset: any,
  publicUrl: string | null = null
) {
  return {
    id: asset.id,
    kind: asset.kind,
    title: asset.title,
    status: asset.status,
    originalName: asset.originalName,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    durationSeconds: asset.durationSeconds,
    createdBy: asset.createdBy,
    publicUrl,
    errorCode: asset.errorCode,
    errorMessage: asset.errorMessage,
    createdAt: toIso(asset.createdAt),
    updatedAt: toIso(asset.updatedAt),
  };
}

export function serializeMediaJob(job: any) {
  if (!job) return null;
  return {
    id: job.id,
    assetId: job.assetId,
    kind: job.kind,
    status: job.status,
    attempts: job.attempts,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    startedAt: toIso(job.startedAt),
    finishedAt: toIso(job.finishedAt),
    createdAt: toIso(job.createdAt),
  };
}

export async function parseAdminMediaUpload(
  request: Request,
  beforeFile?: (input: MultipartBeforeFileInput) => Promise<void> | void
) {
  return parseMultipartUpload(request, {
    tempDir: tempDirectory(),
    maxFileBytes: 4 * 1024 * 1024 * 1024,
    beforeFile,
  });
}

export async function parseAttachmentUpload(
  request: Request,
  beforeFile?: (input: MultipartBeforeFileInput) => Promise<void> | void
) {
  return parseMultipartUpload(request, {
    tempDir: tempDirectory(),
    maxFileBytes: 50 * 1024 * 1024,
    beforeFile,
  });
}

export async function parseUserImageUpload(
  request: Request,
  beforeFile?: (input: MultipartBeforeFileInput) => Promise<void> | void
) {
  return parseMultipartUpload(request, {
    tempDir: tempDirectory(),
    maxFileBytes: 10 * 1024 * 1024,
    beforeFile,
  });
}

export async function removeParsedUpload(parsed: ParsedUpload | null) {
  if (!parsed) return;
  const { rm } = await import('node:fs/promises');
  await rm(parsed.file.tempPath, { force: true });
}
