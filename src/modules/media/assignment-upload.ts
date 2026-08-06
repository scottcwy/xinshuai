import { open } from 'node:fs/promises';
import {
  and,
  count,
  eq,
  gt,
  inArray,
  isNull,
  like,
  lt,
  ne,
  sql,
} from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import {
  assignment,
  assignmentVersionAttachment,
  auditLog,
  mediaAsset,
  mediaUploadSession,
  submissionAttachment,
} from '@/config/db/schema';
import {
  assertMediaAssetMimeAllowed,
  ASSIGNMENT_NON_VIDEO_MAX_BYTES,
  ASSIGNMENT_NON_VIDEO_MAX_COUNT,
  ASSIGNMENT_NON_VIDEO_TOTAL_BYTES,
  ASSIGNMENT_VIDEO_MAX_BYTES,
  ASSIGNMENT_VIDEO_MAX_COUNT,
  ASSIGNMENT_VIDEO_TOTAL_BYTES,
} from '@/modules/assignments/policy';
import { getUuid } from '@/lib/hash';

import {
  issueCosUploadCredentials,
  type CosUploadCredentials,
} from './cos-sts';
import { assignmentMediaObjectKey } from './keys';
import {
  createMinioUploadAuthorization,
  type MinioUploadAuthorization,
} from './minio-upload';
import { parseMultipartUpload, type MultipartUpload } from './multipart';
import { r2ObjectStore, type R2ObjectStore } from './r2';
import {
  createClamAvScanner,
  putObjectWithCompensation,
  removeParsedUpload,
} from './upload-service';
import { assertClamAvClean, type ClamAvScanner } from './validation';

export const ASSIGNMENT_MEDIA_PENDING_TTL_MS = 24 * 60 * 60 * 1000;

export const ASSIGNMENT_MEDIA_SESSION_STATUSES = [
  'pending',
  'completed',
  'cancelled',
  'failed',
  'expired',
] as const;
export type AssignmentMediaSessionStatus =
  (typeof ASSIGNMENT_MEDIA_SESSION_STATUSES)[number];

type AssignmentMediaError = Error & { code: string };

function assignmentMediaError(
  code: string,
  message: string
): AssignmentMediaError {
  const error = new Error(message) as AssignmentMediaError;
  error.code = code;
  return error;
}

function tempDirectory() {
  const configured = envConfigs.media_temp_dir.trim();
  if (!configured) {
    throw assignmentMediaError(
      'MEDIA_TEMP_STORAGE_UNAVAILABLE',
      '临时目录未配置'
    );
  }
  return configured;
}

export async function readFileHeader(filePath: string, bytes = 512) {
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

const IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);
const IMAGE_MIME_EXTENSIONS: Record<string, readonly string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
};
const OFFICE_MIME_EXTENSIONS: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'pptx',
};

function fileExtension(filename: string) {
  const match = filename.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] || '';
}

function looksLikeText(header: Uint8Array) {
  const sample = header.subarray(0, 512);
  for (const byte of sample) {
    if (byte === 0) return false;
  }
  return sample.length > 0;
}

/**
 * Frozen spec §9: real-type validation for assignment non-video uploads.
 * Office files are ZIP containers and can only be matched by container magic
 * plus declared MIME/extension; txt/csv must not contain NUL bytes.
 */
export function assertAssignmentNonVideoMime(input: {
  declaredMime: string;
  filename: string;
  header: Uint8Array;
}) {
  const declared = input.declaredMime.split(';', 1)[0].trim().toLowerCase();
  assertMediaAssetMimeAllowed('attachment', declared);
  const extension = fileExtension(input.filename);
  const startsWith = (...bytes: number[]) =>
    bytes.every((value, index) => input.header[index] === value);

  if (IMAGE_MIMES.has(declared)) {
    const detected =
      (startsWith(0xff, 0xd8, 0xff) && 'image/jpeg') ||
      (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) &&
        'image/png') ||
      (startsWith(0x47, 0x49, 0x46, 0x38) && 'image/gif') ||
      (startsWith(0x52, 0x49, 0x46, 0x46) &&
        input.header[8] === 0x57 &&
        input.header[9] === 0x45 &&
        input.header[10] === 0x42 &&
        input.header[11] === 0x50 &&
        'image/webp');
    if (detected !== declared) {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_INVALID',
        '图片真实类型与声明不一致'
      );
    }
    if (!IMAGE_MIME_EXTENSIONS[declared]?.includes(extension)) {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_INVALID',
        '图片扩展名与声明类型不一致'
      );
    }
    return { kind: 'image' as const, mimeType: declared, extension };
  }
  if (declared === 'application/pdf') {
    if (!startsWith(0x25, 0x50, 0x44, 0x46)) {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_INVALID',
        'PDF 文件签名无效'
      );
    }
    if (extension !== 'pdf') {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_INVALID',
        'PDF 扩展名与声明类型不一致'
      );
    }
    return { kind: 'attachment' as const, mimeType: declared, extension };
  }
  if (declared in OFFICE_MIME_EXTENSIONS) {
    if (!startsWith(0x50, 0x4b, 0x03, 0x04)) {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_INVALID',
        'Office 文件必须是 ZIP 容器'
      );
    }
    if (extension !== OFFICE_MIME_EXTENSIONS[declared]) {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_INVALID',
        'Office 文件扩展名与声明类型不一致'
      );
    }
    return { kind: 'attachment' as const, mimeType: declared, extension };
  }
  if (declared === 'text/plain' || declared === 'text/csv') {
    if (!looksLikeText(input.header)) {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_INVALID',
        '文本文件包含二进制内容'
      );
    }
    const expectedExtension = declared === 'text/plain' ? 'txt' : 'csv';
    if (extension !== expectedExtension) {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_INVALID',
        '文本文件扩展名与声明类型不一致'
      );
    }
    return { kind: 'attachment' as const, mimeType: declared, extension };
  }
  throw assignmentMediaError('ASSIGNMENT_MEDIA_INVALID', '不支持的文件类型');
}

function mediaCategory(kind: 'image' | 'attachment' | 'video') {
  return kind === 'video' ? 'video' : 'nonVideo';
}

async function countScopeUnboundAssets(
  tx: any,
  input: {
    actorId: string;
    assignmentId: string;
    category: 'video' | 'nonVideo';
    now: Date;
    excludeAssetId?: string;
  }
) {
  const kindFilter =
    input.category === 'video'
      ? eq(mediaAsset.kind, 'video')
      : inArray(mediaAsset.kind, ['image', 'attachment']);
  const [row] = await tx
    .select({
      value: count(),
      totalBytes: sql<number>`COALESCE(SUM(${mediaAsset.sizeBytes}), 0)`,
    })
    .from(mediaAsset)
    .innerJoin(
      mediaUploadSession,
      eq(mediaUploadSession.assetId, mediaAsset.id)
    )
    .where(
      and(
        eq(mediaAsset.ownerUserId, input.actorId),
        eq(mediaUploadSession.actorId, input.actorId),
        eq(mediaUploadSession.scopeType, 'assignment'),
        eq(mediaUploadSession.scopeId, input.assignmentId),
        inArray(mediaUploadSession.status, ['pending', 'completed']),
        gt(mediaUploadSession.expiresAt, input.now),
        eq(mediaAsset.bucketClass, 'private-business'),
        isNull(mediaAsset.deletedAt),
        gt(mediaAsset.pendingExpiresAt, input.now),
        kindFilter,
        ...(input.excludeAssetId
          ? [ne(mediaAsset.id, input.excludeAssetId)]
          : []),
        like(mediaAsset.sourceKey, `assignment-media/${input.actorId}/%`),
        sql`NOT EXISTS (SELECT 1 FROM ${assignmentVersionAttachment} ava WHERE ava.asset_id = ${mediaAsset.id})`,
        sql`NOT EXISTS (SELECT 1 FROM ${submissionAttachment} sa WHERE sa.asset_id = ${mediaAsset.id})`
      )
    );
  return {
    count: Number(row?.value || 0),
    totalBytes: Number(row?.totalBytes || 0),
  };
}

/**
 * Upload-time quota (spec §10): a scope may hold at most 5 videos and 5
 * non-video files that are uploaded but not yet bound to a version or
 * submission ("in flight"). Binding clears pendingExpiresAt and the asset
 * drops out of this count, so editing a saved version or submitting again is
 * never blocked by already-bound media. Final limits are re-checked at save
 * time from the extracted content references.
 */
async function assertAssignmentMediaQuota(
  tx: any,
  input: {
    actorId: string;
    assignmentId: string;
    kind: 'image' | 'attachment' | 'video';
    now: Date;
    additionalCount: 0 | 1;
    additionalSizeBytes: number;
    excludeAssetId?: string;
  }
) {
  const category = mediaCategory(input.kind);
  const current = await countScopeUnboundAssets(tx, {
    actorId: input.actorId,
    assignmentId: input.assignmentId,
    category,
    now: input.now,
    excludeAssetId: input.excludeAssetId,
  });
  const limit =
    category === 'video'
      ? ASSIGNMENT_VIDEO_MAX_COUNT
      : ASSIGNMENT_NON_VIDEO_MAX_COUNT;
  if (current.count + input.additionalCount > limit) {
    throw assignmentMediaError(
      'ASSIGNMENT_MEDIA_LIMIT',
      category === 'video'
        ? `每个作业版本最多 ${ASSIGNMENT_VIDEO_MAX_COUNT} 个视频`
        : `图片和附件合计最多 ${ASSIGNMENT_NON_VIDEO_MAX_COUNT} 个`
    );
  }
  const totalLimit =
    category === 'video'
      ? ASSIGNMENT_VIDEO_TOTAL_BYTES
      : ASSIGNMENT_NON_VIDEO_TOTAL_BYTES;
  if (current.totalBytes + input.additionalSizeBytes > totalLimit) {
    throw assignmentMediaError(
      'ASSIGNMENT_MEDIA_LIMIT',
      category === 'video'
        ? '视频合计不得超过 500 MB'
        : '图片和附件合计不得超过 50 MB'
    );
  }
}

async function assertAssignmentActive(
  tx: any,
  assignmentId: string,
  expectedCourseId?: string
) {
  const [row] = await tx
    .select({ id: assignment.id, courseId: assignment.courseId })
    .from(assignment)
    .where(and(eq(assignment.id, assignmentId), isNull(assignment.deletedAt)))
    .limit(1)
    .for('update');
  if (!row) {
    throw assignmentMediaError('ASSIGNMENT_NOT_FOUND', '作业不存在');
  }
  if (expectedCourseId && row.courseId !== expectedCourseId) {
    throw assignmentMediaError('ASSIGNMENT_NOT_FOUND', '作业不存在');
  }
}

async function writeAssignmentMediaAudit(
  tx: any,
  input: {
    actorId: string;
    action: string;
    resourceId: string;
    after: Record<string, unknown>;
    now: Date;
  }
) {
  await tx.insert(auditLog).values({
    id: getUuid(),
    actorId: input.actorId,
    action: input.action,
    resourceType: 'assignment',
    resourceId: input.resourceId,
    beforeJson: null,
    afterJson: JSON.stringify(input.after),
    ip: null,
    userAgent: null,
  });
}

export async function parseAssignmentNonVideoUpload(request: Request) {
  return parseMultipartUpload(request, {
    tempDir: tempDirectory(),
    maxFileBytes: ASSIGNMENT_NON_VIDEO_MAX_BYTES,
  });
}

export type AssignmentNonVideoUploadInput = {
  actorId: string;
  assignmentId: string;
  /** Admin routes pass the route courseId; learner routes omit it. */
  expectedCourseId?: string;
  parsed: MultipartUpload;
  now?: Date;
  clamav?: ClamAvScanner;
  objectStore?: R2ObjectStore;
};

export async function createAssignmentNonVideoUpload(
  input: AssignmentNonVideoUploadInput
) {
  const now = input.now || new Date();
  const objectStore = input.objectStore || r2ObjectStore;
  const parsed = input.parsed;
  let sourceKey: string | null = null;
  let objectUploaded = false;
  try {
    if (parsed.file.sizeBytes > ASSIGNMENT_NON_VIDEO_MAX_BYTES) {
      throw assignmentMediaError(
        'ASSIGNMENT_MEDIA_LIMIT',
        '单个图片或附件不得超过 50 MB'
      );
    }
    const header = await readFileHeader(parsed.file.tempPath);
    const { kind, mimeType, extension } = assertAssignmentNonVideoMime({
      declaredMime: parsed.file.mimeType,
      filename: parsed.file.filename,
      header,
    });
    const scanner = input.clamav || createClamAvScanner();
    assertClamAvClean(await scanner.scan(parsed.file.tempPath));

    const assetId = getUuid();
    sourceKey = assignmentMediaObjectKey(input.actorId, assetId, extension);
    await putObjectWithCompensation(objectStore, {
      bucketClass: 'private-business',
      key: sourceKey,
      filePath: parsed.file.tempPath,
      contentType: mimeType,
    });
    objectUploaded = true;

    const sessionId = getUuid();
    const pendingExpiresAt = new Date(
      now.getTime() + ASSIGNMENT_MEDIA_PENDING_TTL_MS
    );
    return await db().transaction(async (tx: any) => {
      await assertAssignmentActive(
        tx,
        input.assignmentId,
        input.expectedCourseId
      );
      await assertAssignmentMediaQuota(tx, {
        actorId: input.actorId,
        assignmentId: input.assignmentId,
        kind,
        now,
        additionalCount: 1,
        additionalSizeBytes: parsed.file.sizeBytes,
      });

      const [asset] = await tx
        .insert(mediaAsset)
        .values({
          id: assetId,
          kind,
          bucketClass: 'private-business',
          title: parsed.file.filename,
          sourceKey,
          manifestKey: null,
          originalName: parsed.file.filename,
          mimeType,
          sha256: parsed.file.sha256,
          createdBy: input.actorId,
          ownerUserId: input.actorId,
          pendingExpiresAt,
          status: 'ready',
          errorCode: null,
          errorMessage: null,
          durationSeconds: null,
          sizeBytes: parsed.file.sizeBytes,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!asset) {
        throw assignmentMediaError('MEDIA_CREATE_FAILED', '媒体资产创建失败');
      }
      const [session] = await tx
        .insert(mediaUploadSession)
        .values({
          id: sessionId,
          actorId: input.actorId,
          kind,
          assetId,
          bucketClass: 'private-business',
          sourceKey,
          originalName: parsed.file.filename,
          mimeType,
          declaredSizeBytes: parsed.file.sizeBytes,
          status: 'completed',
          uploadId: null,
          scopeType: 'assignment',
          scopeId: input.assignmentId,
          expiresAt: pendingExpiresAt,
          confirmedAt: now,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!session) {
        throw assignmentMediaError(
          'MEDIA_UPLOAD_SESSION_CREATE_FAILED',
          '上传会话创建失败'
        );
      }
      await writeAssignmentMediaAudit(tx, {
        actorId: input.actorId,
        action: 'assignment.media.upload',
        resourceId: input.assignmentId,
        after: {
          assetId: asset.id,
          sessionId: session.id,
          kind,
          mimeType,
          sizeBytes: parsed.file.sizeBytes,
        },
        now,
      });
      return {
        asset: {
          id: asset.id,
          kind: asset.kind,
          originalName: asset.originalName,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          status: asset.status,
        },
        session: { id: session.id },
      };
    });
  } catch (error) {
    if (objectUploaded && sourceKey) {
      await objectStore
        .deleteObject({ bucketClass: 'private-business', key: sourceKey })
        .catch(() => undefined);
    }
    throw error;
  } finally {
    await removeParsedUpload(parsed).catch(() => undefined);
  }
}

export type AssignmentVideoAuthorization = {
  provider: 'cos' | 'minio';
  sessionId: string;
  assetId: string;
  key: string;
  bucket: string;
  region: string;
  credentials?: CosUploadCredentials;
  uploadUrl?: string;
  contentType?: string;
  expiresAt: Date;
};

export type AuthorizeAssignmentVideoUploadInput = {
  actorId: string;
  assignmentId: string;
  /** Admin routes pass the route courseId; learner routes omit it. */
  expectedCourseId?: string;
  filename: string;
  mimeType: string;
  declaredSizeBytes: number;
  now?: Date;
  objectStore?: R2ObjectStore;
};

/**
 * Authorization step for direct assignment video upload. Production uses COS
 * STS; local MinIO testing opts into a short-lived S3 presigned PUT URL. Both
 * providers validate storage before creating persistent pending state, so an
 * unavailable storage service cannot orphan an asset or upload session.
 */
export async function authorizeAssignmentVideoUpload(
  input: AuthorizeAssignmentVideoUploadInput
): Promise<AssignmentVideoAuthorization> {
  const now = input.now || new Date();
  const mimeType = input.mimeType.split(';', 1)[0].trim().toLowerCase();
  assertMediaAssetMimeAllowed('video', mimeType);
  if (
    !Number.isSafeInteger(input.declaredSizeBytes) ||
    input.declaredSizeBytes <= 0
  ) {
    throw assignmentMediaError('ASSIGNMENT_MEDIA_INVALID', '视频声明大小无效');
  }
  if (input.declaredSizeBytes > ASSIGNMENT_VIDEO_MAX_BYTES) {
    throw assignmentMediaError(
      'ASSIGNMENT_MEDIA_LIMIT',
      '单个视频不得超过 500 MB'
    );
  }
  const extension = fileExtension(input.filename);
  const expectedExtension =
    mimeType === 'video/mp4'
      ? 'mp4'
      : mimeType === 'video/webm'
        ? 'webm'
        : null;
  if (!expectedExtension || extension !== expectedExtension) {
    throw assignmentMediaError(
      'ASSIGNMENT_MEDIA_INVALID',
      '视频仅支持 MP4 和 WebM'
    );
  }

  const provider =
    envConfigs.assignment_video_upload_provider.trim().toLowerCase() === 'minio'
      ? 'minio'
      : 'cos';
  const assetId = getUuid();
  const sourceKey = assignmentMediaObjectKey(input.actorId, assetId, extension);
  const sessionExpiresAt = new Date(
    now.getTime() + ASSIGNMENT_MEDIA_PENDING_TTL_MS
  );
  let bucket: string;
  let region: string;
  let uploadGrant:
    | { provider: 'cos'; credentials: CosUploadCredentials; expiresAt: Date }
    | MinioUploadAuthorization;

  if (provider === 'minio') {
    bucket = envConfigs.r2_private_bucket.trim();
    region = envConfigs.r2_private_region.trim();
    const issued = await createMinioUploadAuthorization({
      config: {
        bucket,
        endpoint: envConfigs.r2_private_endpoint,
        accessKey: envConfigs.r2_private_access_key,
        secretKey: envConfigs.r2_private_secret_key,
        region,
      },
      key: sourceKey,
      contentType: mimeType,
      now,
    });
    uploadGrant = issued;
  } else {
    bucket = envConfigs.cos_bucket.trim();
    region = envConfigs.cos_region.trim();
    if (!bucket || !region) {
      throw assignmentMediaError(
        'COS_STS_UNAVAILABLE',
        'COS 直传未配置（缺少 COS_BUCKET/COS_REGION）'
      );
    }
    // The browser uploads to COS, but confirm/HEAD/delete and signed URLs use
    // the existing R2_PRIVATE_* S3-compatible config. Both must point at the
    // same private bucket, otherwise uploads silently fail.
    const privateBucket = envConfigs.r2_private_bucket.trim();
    if (!privateBucket || privateBucket !== bucket) {
      throw assignmentMediaError(
        'COS_STS_UNAVAILABLE',
        'COS_BUCKET 必须与 R2_PRIVATE_BUCKET 指向同一个私有 Bucket'
      );
    }
    const issued = await issueCosUploadCredentials({
      bucket,
      region,
      key: sourceKey,
      now,
    });
    uploadGrant = {
      provider: 'cos',
      credentials: issued.credentials,
      expiresAt: issued.expiredAt,
    };
  }

  const sessionId = await db().transaction(async (tx: any) => {
    await assertAssignmentActive(
      tx,
      input.assignmentId,
      input.expectedCourseId
    );
    await assertAssignmentMediaQuota(tx, {
      actorId: input.actorId,
      assignmentId: input.assignmentId,
      kind: 'video',
      now,
      additionalCount: 1,
      additionalSizeBytes: input.declaredSizeBytes,
    });
    const [asset] = await tx
      .insert(mediaAsset)
      .values({
        id: assetId,
        kind: 'video',
        bucketClass: 'private-business',
        title: input.filename,
        sourceKey,
        manifestKey: null,
        originalName: input.filename,
        mimeType,
        sha256: null,
        createdBy: input.actorId,
        ownerUserId: input.actorId,
        pendingExpiresAt: sessionExpiresAt,
        status: 'processing',
        errorCode: null,
        errorMessage: null,
        durationSeconds: null,
        sizeBytes: input.declaredSizeBytes,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!asset) {
      throw assignmentMediaError('MEDIA_CREATE_FAILED', '媒体资产创建失败');
    }
    const [session] = await tx
      .insert(mediaUploadSession)
      .values({
        id: getUuid(),
        actorId: input.actorId,
        kind: 'video',
        assetId,
        bucketClass: 'private-business',
        sourceKey,
        originalName: input.filename,
        mimeType,
        declaredSizeBytes: input.declaredSizeBytes,
        status: 'pending',
        uploadId: null,
        scopeType: 'assignment',
        scopeId: input.assignmentId,
        expiresAt: sessionExpiresAt,
        confirmedAt: null,
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!session) {
      throw assignmentMediaError(
        'MEDIA_UPLOAD_SESSION_CREATE_FAILED',
        '上传会话创建失败'
      );
    }
    await writeAssignmentMediaAudit(tx, {
      actorId: input.actorId,
      action: 'assignment.media.video.authorize',
      resourceId: input.assignmentId,
      after: {
        assetId,
        sessionId: session.id,
        mimeType,
        declaredSizeBytes: input.declaredSizeBytes,
      },
      now,
    });
    return session.id;
  });

  return {
    provider,
    sessionId,
    assetId,
    key: sourceKey,
    bucket,
    region,
    ...(uploadGrant.provider === 'minio'
      ? {
          uploadUrl: uploadGrant.uploadUrl,
          contentType: uploadGrant.contentType,
        }
      : { credentials: uploadGrant.credentials }),
    expiresAt: uploadGrant.expiresAt,
  };
}

export type HeadObjectResult = {
  exists: boolean;
  sizeBytes: number | null;
  contentType: string | null;
};

export function assertAssignmentVideoObjectMatches(input: {
  head: HeadObjectResult;
  declaredSizeBytes: number | null;
  mimeType: string;
}) {
  if (!input.head.exists) {
    throw assignmentMediaError(
      'ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH',
      '私有对象存储对象不存在，上传未完成'
    );
  }
  if (
    input.head.sizeBytes === null ||
    input.declaredSizeBytes === null ||
    input.head.sizeBytes !== input.declaredSizeBytes
  ) {
    throw assignmentMediaError(
      'ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH',
      '私有对象存储对象大小与声明不一致'
    );
  }
  const normalized = input.head.contentType
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  if (!normalized || normalized !== input.mimeType) {
    throw assignmentMediaError(
      'ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH',
      '私有对象存储对象 Content-Type 与声明不一致'
    );
  }
}

export async function headAssignmentMediaObject(input: {
  key: string;
  bucketClass?: 'private-business';
  objectStore?: R2ObjectStore;
}): Promise<HeadObjectResult> {
  const { AwsClient } = await import('aws4fetch');
  const bucketClass = input.bucketClass || 'private-business';
  const config =
    bucketClass === 'private-business'
      ? {
          bucket: envConfigs.r2_private_bucket,
          endpoint: envConfigs.r2_private_endpoint,
          accessKey: envConfigs.r2_private_access_key,
          secretKey: envConfigs.r2_private_secret_key,
          region: envConfigs.r2_private_region,
        }
      : null;
  if (
    !config ||
    !config.bucket ||
    !config.endpoint ||
    !config.accessKey ||
    !config.secretKey
  ) {
    throw assignmentMediaError(
      'MEDIA_STORAGE_UNAVAILABLE',
      '私有对象存储配置不完整'
    );
  }
  const { buildS3ObjectUrl } = await import('@/core/storage/object-url');
  const url = buildS3ObjectUrl({
    endpoint: config.endpoint,
    bucket: config.bucket,
    key: input.key,
  });
  const client = new AwsClient({
    accessKeyId: config.accessKey,
    secretAccessKey: config.secretKey,
    region: config.region || 'auto',
    service: 's3',
  });
  const response = await client.fetch(new Request(url, { method: 'HEAD' }));
  if (response.status === 404)
    return { exists: false, sizeBytes: null, contentType: null };
  if (!response.ok) {
    throw assignmentMediaError(
      'MEDIA_STORAGE_UNAVAILABLE',
      `对象 HEAD 失败：${response.status}`
    );
  }
  const sizeRaw = response.headers.get('content-length');
  const sizeBytes = sizeRaw ? Number(sizeRaw) : null;
  return {
    exists: true,
    sizeBytes: Number.isSafeInteger(sizeBytes) ? sizeBytes : null,
    contentType: response.headers.get('content-type'),
  };
}

export type ConfirmAssignmentVideoUploadInput = {
  sessionId: string;
  actorId: string;
  /** Expected session scope; routes pass the assignmentId from the URL. */
  assignmentId: string;
  /** Admin routes bind assignmentId to their course route. */
  expectedCourseId?: string;
  now?: Date;
  objectStore?: R2ObjectStore;
};

function isAssignmentVideoSession(
  session: any,
  input: {
    actorId: string;
    assignmentId: string;
  }
) {
  return Boolean(
    session &&
    session.actorId === input.actorId &&
    session.scopeType === 'assignment' &&
    session.scopeId === input.assignmentId &&
    session.kind === 'video' &&
    session.bucketClass === 'private-business' &&
    session.assetId
  );
}

async function loadUploadSession(sessionId: string) {
  const [session] = await db()
    .select()
    .from(mediaUploadSession)
    .where(eq(mediaUploadSession.id, sessionId))
    .limit(1);
  return session || null;
}

async function settleFailedVideoUpload(input: {
  session: any;
  actorId: string;
  assignmentId: string;
  status: 'failed' | 'expired';
  error: unknown;
  now: Date;
  objectStore: R2ObjectStore;
}) {
  const typed = input.error as { code?: unknown; message?: unknown } | null;
  const code =
    typeof typed?.code === 'string' && typed.code.trim()
      ? typed.code.trim().slice(0, 100)
      : 'ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH';
  const message =
    typeof typed?.message === 'string' && typed.message.trim()
      ? typed.message.trim().slice(0, 2000)
      : '视频上传确认失败，请重新发起上传';

  const settled = await db().transaction(async (tx: any) => {
    const [session] = await tx
      .update(mediaUploadSession)
      .set({
        status: input.status,
        errorCode: code,
        errorMessage: message,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mediaUploadSession.id, input.session.id),
          eq(mediaUploadSession.actorId, input.actorId),
          eq(mediaUploadSession.scopeId, input.assignmentId),
          eq(mediaUploadSession.status, 'pending')
        )
      )
      .returning({ id: mediaUploadSession.id });
    if (!session) return false;

    if (input.session.assetId) {
      const [asset] = await tx
        .update(mediaAsset)
        .set({
          status: 'failed',
          manifestKey: null,
          errorCode: code,
          errorMessage: message,
          deletedAt: input.now,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(mediaAsset.id, input.session.assetId),
            eq(mediaAsset.status, 'processing'),
            isNull(mediaAsset.deletedAt)
          )
        )
        .returning({ id: mediaAsset.id });
      if (!asset) {
        throw assignmentMediaError(
          'ASSIGNMENT_UPLOAD_SESSION_INVALID',
          '上传失败且媒体资产状态未能同步，请重新发起上传'
        );
      }
    }

    await writeAssignmentMediaAudit(tx, {
      actorId: input.actorId,
      action: 'assignment.media.video.confirm_failed',
      resourceId: input.assignmentId,
      after: {
        assetId: input.session.assetId,
        sessionId: input.session.id,
        status: input.status,
        errorCode: code,
      },
      now: input.now,
    });
    return true;
  });
  if (settled) {
    await input.objectStore
      .deleteObject({
        bucketClass: 'private-business',
        key: input.session.sourceKey,
      })
      .catch(() => undefined);
  }
}

/**
 * Frozen spec §10 step 8-9: confirms a direct upload by HEAD-checking the
 * expected object, then marks asset ready and session completed. The HEAD
 * network call happens outside the database transaction; the transaction
 * re-reads and re-validates the session, re-checks the scope aggregate video
 * limits, then writes.
 */
export async function confirmAssignmentVideoUpload(
  input: ConfirmAssignmentVideoUploadInput
) {
  const now = input.now || new Date();
  const objectStore = input.objectStore || r2ObjectStore;
  await assertAssignmentActive(
    db(),
    input.assignmentId,
    input.expectedCourseId
  );
  const session = await loadUploadSession(input.sessionId);
  if (!isAssignmentVideoSession(session, input)) {
    throw assignmentMediaError(
      'ASSIGNMENT_UPLOAD_SESSION_INVALID',
      '上传会话不存在'
    );
  }
  if (
    session.status === 'cancelled' ||
    session.status === 'failed' ||
    session.status === 'expired'
  ) {
    throw assignmentMediaError(
      'ASSIGNMENT_UPLOAD_SESSION_EXPIRED',
      '上传会话已失效，请重新发起上传'
    );
  }
  if (session.status === 'completed') {
    const [asset] = await db()
      .select()
      .from(mediaAsset)
      .where(eq(mediaAsset.id, session.assetId))
      .limit(1);
    if (
      !asset ||
      asset.status !== 'ready' ||
      asset.deletedAt ||
      asset.kind !== 'video' ||
      asset.bucketClass !== 'private-business' ||
      asset.sourceKey !== session.sourceKey
    ) {
      throw assignmentMediaError(
        'ASSIGNMENT_UPLOAD_SESSION_INVALID',
        '已完成上传的媒体资产状态无效'
      );
    }
    return { session, asset };
  }
  if (session.expiresAt <= now) {
    const error = assignmentMediaError(
      'ASSIGNMENT_UPLOAD_SESSION_EXPIRED',
      '上传会话已过期，请重新发起上传'
    );
    await settleFailedVideoUpload({
      session,
      actorId: input.actorId,
      assignmentId: input.assignmentId,
      status: 'expired',
      error,
      now,
      objectStore,
    });
    throw error;
  }

  let head: HeadObjectResult;
  try {
    head = await headAssignmentMediaObject({ key: session.sourceKey });
    assertAssignmentVideoObjectMatches({
      head,
      declaredSizeBytes: session.declaredSizeBytes,
      mimeType: session.mimeType,
    });
  } catch (error) {
    await settleFailedVideoUpload({
      session,
      actorId: input.actorId,
      assignmentId: input.assignmentId,
      status: 'failed',
      error,
      now,
      objectStore,
    });
    throw error;
  }

  try {
    return await db().transaction(async (tx: any) => {
      await assertAssignmentActive(
        tx,
        input.assignmentId,
        input.expectedCourseId
      );
      const [current] = await tx
        .select()
        .from(mediaUploadSession)
        .where(eq(mediaUploadSession.id, input.sessionId))
        .limit(1);
      if (!isAssignmentVideoSession(current, input)) {
        throw assignmentMediaError(
          'ASSIGNMENT_UPLOAD_SESSION_INVALID',
          '上传会话不存在'
        );
      }
      if (current.status !== 'pending') {
        throw assignmentMediaError(
          'ASSIGNMENT_UPLOAD_SESSION_INVALID',
          '上传会话状态已变化'
        );
      }

      // Frozen spec §10: the confirm step re-checks count and aggregate size.
      await assertAssignmentMediaQuota(tx, {
        actorId: input.actorId,
        assignmentId: input.assignmentId,
        kind: 'video',
        now,
        additionalCount: 1,
        additionalSizeBytes: head.sizeBytes || 0,
        excludeAssetId: current.assetId,
      });

      const [updatedAsset] = await tx
        .update(mediaAsset)
        .set({ status: 'ready', updatedAt: now })
        .where(
          and(
            eq(mediaAsset.id, current.assetId),
            eq(mediaAsset.status, 'processing'),
            isNull(mediaAsset.deletedAt)
          )
        )
        .returning();
      if (!updatedAsset) {
        throw assignmentMediaError(
          'ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH',
          '媒体资产状态已变化，请重新发起上传'
        );
      }
      const [updatedSession] = await tx
        .update(mediaUploadSession)
        .set({ status: 'completed', confirmedAt: now, updatedAt: now })
        .where(
          and(
            eq(mediaUploadSession.id, current.id),
            eq(mediaUploadSession.status, 'pending')
          )
        )
        .returning();
      if (!updatedSession) {
        throw assignmentMediaError(
          'ASSIGNMENT_UPLOAD_SESSION_INVALID',
          '上传会话状态已变化'
        );
      }
      await writeAssignmentMediaAudit(tx, {
        actorId: input.actorId,
        action: 'assignment.media.video.confirm',
        resourceId: current.scopeId,
        after: {
          assetId: updatedAsset.id,
          sessionId: current.id,
          sizeBytes: head.sizeBytes,
        },
        now,
      });
      return {
        session: updatedSession,
        asset: updatedAsset,
      };
    });
  } catch (error) {
    await settleFailedVideoUpload({
      session,
      actorId: input.actorId,
      assignmentId: input.assignmentId,
      status: 'failed',
      error,
      now,
      objectStore,
    });
    throw error;
  }
}

export type CancelAssignmentVideoUploadInput = {
  sessionId: string;
  actorId: string;
  /** Expected session scope; routes pass the assignmentId from the URL. */
  assignmentId: string;
  /** Admin routes bind assignmentId to their course route. */
  expectedCourseId?: string;
  reason?: string;
  now?: Date;
  objectStore?: R2ObjectStore;
};

export async function cancelAssignmentVideoUpload(
  input: CancelAssignmentVideoUploadInput
) {
  const now = input.now || new Date();
  const objectStore = input.objectStore || r2ObjectStore;
  const result = await db().transaction(async (tx: any) => {
    await assertAssignmentActive(
      tx,
      input.assignmentId,
      input.expectedCourseId
    );
    const [session] = await tx
      .select()
      .from(mediaUploadSession)
      .where(eq(mediaUploadSession.id, input.sessionId))
      .limit(1);
    if (!isAssignmentVideoSession(session, input)) {
      throw assignmentMediaError(
        'ASSIGNMENT_UPLOAD_SESSION_INVALID',
        '上传会话不存在'
      );
    }
    if (session.status === 'completed') {
      throw assignmentMediaError(
        'ASSIGNMENT_UPLOAD_SESSION_INVALID',
        '已完成的上传不能取消'
      );
    }
    const [updated] = await tx
      .update(mediaUploadSession)
      .set({
        status: 'cancelled',
        errorCode: 'USER_CANCELLED',
        errorMessage: input.reason?.slice(0, 500) || null,
        updatedAt: now,
      })
      .where(
        and(
          eq(mediaUploadSession.id, session.id),
          inArray(mediaUploadSession.status, ['pending'])
        )
      )
      .returning();
    if (!updated) {
      throw assignmentMediaError(
        'ASSIGNMENT_UPLOAD_SESSION_INVALID',
        '上传会话状态已变化'
      );
    }
    if (session.assetId) {
      await tx
        .update(mediaAsset)
        .set({ deletedAt: now, status: 'failed', updatedAt: now })
        .where(
          and(eq(mediaAsset.id, session.assetId), isNull(mediaAsset.deletedAt))
        );
    }
    await writeAssignmentMediaAudit(tx, {
      actorId: input.actorId,
      action: 'assignment.media.video.cancel',
      resourceId: session.scopeId,
      after: {
        assetId: session.assetId,
        sessionId: session.id,
        reason: input.reason?.slice(0, 500) || null,
      },
      now,
    });
    return { updated, sourceKey: session.sourceKey };
  });
  await objectStore
    .deleteObject({
      bucketClass: 'private-business',
      key: result.sourceKey,
    })
    .catch(() => undefined);
  return result.updated;
}

async function isAssetReferenced(tx: any, assetId: string) {
  const [versionRef] = await tx
    .select({ id: assignmentVersionAttachment.id })
    .from(assignmentVersionAttachment)
    .where(eq(assignmentVersionAttachment.assetId, assetId))
    .limit(1);
  if (versionRef) return true;
  const [submissionRef] = await tx
    .select({ id: submissionAttachment.id })
    .from(submissionAttachment)
    .where(eq(submissionAttachment.assetId, assetId))
    .limit(1);
  return Boolean(submissionRef);
}

/**
 * Frozen spec §14: idempotent cleanup for expired upload sessions and
 * unreferenced pending assets. Object deletion is best-effort and observable;
 * database soft-delete happens first.
 */
export async function cleanupAssignmentMedia(input: {
  now?: Date;
  objectStore?: R2ObjectStore;
  onError?: (error: unknown) => void;
}) {
  const now = input.now || new Date();
  const objectStore = input.objectStore || r2ObjectStore;
  const errors: unknown[] = [];
  const report = (error: unknown) => {
    errors.push(error);
    input.onError?.(error);
  };

  // Assets soft-deleted via the expired-session path must still have their
  // objects removed; deleting objects after the transaction keeps the DB
  // write atomic and the storage deletion best-effort and observable.
  const sessionDeletedObjectKeys: string[] = [];
  await db()
    .transaction(async (tx: any) => {
      const expiredSessions = await tx
        .select()
        .from(mediaUploadSession)
        .where(
          and(
            eq(mediaUploadSession.scopeType, 'assignment'),
            inArray(mediaUploadSession.status, [
              'pending',
              'completed',
              'failed',
              'expired',
              'cancelled',
            ]),
            lt(mediaUploadSession.expiresAt, now)
          )
        )
        .limit(500);
      for (const session of expiredSessions) {
        if (session.status === 'pending' || session.status === 'completed') {
          await tx
            .update(mediaUploadSession)
            .set({ status: 'expired', updatedAt: now })
            .where(eq(mediaUploadSession.id, session.id));
        }
        if (session.assetId) {
          const referenced = await isAssetReferenced(tx, session.assetId);
          if (!referenced) {
            const [asset] = await tx
              .select({ sourceKey: mediaAsset.sourceKey })
              .from(mediaAsset)
              .where(
                and(
                  eq(mediaAsset.id, session.assetId),
                  isNull(mediaAsset.deletedAt)
                )
              )
              .limit(1);
            await tx
              .update(mediaAsset)
              .set({ deletedAt: now, updatedAt: now })
              .where(
                and(
                  eq(mediaAsset.id, session.assetId),
                  isNull(mediaAsset.deletedAt)
                )
              );
            if (asset?.sourceKey || session.sourceKey)
              sessionDeletedObjectKeys.push(
                asset?.sourceKey || session.sourceKey
              );
          }
        }
      }
    })
    .catch(report);
  for (const key of sessionDeletedObjectKeys) {
    await objectStore
      .deleteObject({ bucketClass: 'private-business', key })
      .catch(report);
  }

  const pendingAssets = await db()
    .select()
    .from(mediaAsset)
    .where(
      and(
        eq(mediaAsset.bucketClass, 'private-business'),
        eq(mediaAsset.status, 'ready'),
        isNull(mediaAsset.deletedAt),
        lt(mediaAsset.pendingExpiresAt, now)
      )
    )
    .limit(500)
    .catch((error: unknown) => {
      report(error);
      return [];
    });
  for (const asset of pendingAssets) {
    if (
      !asset.sourceKey.startsWith('assignment-media/') &&
      !asset.sourceKey.startsWith('attachments/')
    ) {
      continue;
    }
    const referenced = await isAssetReferenced(db(), asset.id).catch(
      (error) => {
        report(error);
        return true;
      }
    );
    if (referenced) continue;
    await db()
      .update(mediaAsset)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(mediaAsset.id, asset.id), isNull(mediaAsset.deletedAt)))
      .catch(report);
    await objectStore
      .deleteObject({ bucketClass: 'private-business', key: asset.sourceKey })
      .catch(report);
  }
  return { errors };
}
