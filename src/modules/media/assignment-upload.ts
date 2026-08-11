import { open } from 'node:fs/promises';
import {
  and,
  count,
  desc,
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
  course,
  mediaAsset,
  mediaJob,
  mediaUploadSession,
  submissionAttachment,
} from '@/config/db/schema';
import {
  assertMediaAssetMimeAllowed,
  ASSIGNMENT_MEDIA_MAX_COUNT,
  ASSIGNMENT_MEDIA_TOTAL_BYTES,
} from '@/modules/assignments/policy';
import { hasPermission } from '@/modules/rbac/service';
import { getUuid } from '@/lib/hash';

import {
  assertDirectVideoObjectMatches,
  authorizeDirectVideoUpload,
  cancelDirectVideoUpload,
  confirmDirectVideoUpload,
  directVideoObjectKey,
  type DirectVideoAuthorization,
} from './direct-upload';
import { assignmentMediaObjectKey } from './keys';
import {
  cancelProcessingMediaAssetInTransaction,
  deleteMediaAssetStorage,
  reportMediaStorageCleanupFailure,
} from './management-service';
import { parseMultipartUpload, type MultipartUpload } from './multipart';
import { MEDIA_JOB_CANCELLED } from './policy';
import {
  headR2Object,
  r2ObjectStore,
  type R2ObjectHead,
  type R2ObjectStore,
} from './r2';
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

async function countScopeUnboundAssets(
  tx: any,
  input: {
    actorId: string;
    assignmentId: string;
    now: Date;
    excludeAssetId?: string;
  }
) {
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
 * Upload-time quota (spec v2): a scope may hold at most 100 media files
 * (video + non-video) totaling 1 GB that are uploaded but not yet bound to a
 * version or submission ("in flight"). Binding clears pendingExpiresAt and
 * the asset drops out of this count, so editing a saved version or submitting
 * again is never blocked by already-bound media. Final limits are re-checked
 * at save time from the extracted content references.
 */
async function assertAssignmentMediaQuota(
  tx: any,
  input: {
    actorId: string;
    assignmentId: string;
    now: Date;
    additionalCount: 0 | 1;
    additionalSizeBytes: number;
    excludeAssetId?: string;
  }
) {
  const current = await countScopeUnboundAssets(tx, {
    actorId: input.actorId,
    assignmentId: input.assignmentId,
    now: input.now,
    excludeAssetId: input.excludeAssetId,
  });
  if (current.count + input.additionalCount > ASSIGNMENT_MEDIA_MAX_COUNT) {
    throw assignmentMediaError(
      'ASSIGNMENT_MEDIA_LIMIT',
      `作业媒体最多 ${ASSIGNMENT_MEDIA_MAX_COUNT} 个`
    );
  }
  if (
    current.totalBytes + input.additionalSizeBytes >
    ASSIGNMENT_MEDIA_TOTAL_BYTES
  ) {
    throw assignmentMediaError(
      'ASSIGNMENT_MEDIA_LIMIT',
      '作业媒体合计不得超过 1 GB'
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
    maxFileBytes: ASSIGNMENT_MEDIA_TOTAL_BYTES,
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

export type AssignmentVideoAuthorization = DirectVideoAuthorization;

export type AuthorizeAssignmentVideoUploadInput = {
  actorId: string;
  assignmentId: string;
  /** Admin routes pass the route courseId; learner routes omit it. */
  expectedCourseId?: string;
  filename: string;
  mimeType: string;
  declaredSizeBytes: number;
  idempotencyKey?: string;
  now?: Date;
  objectStore?: R2ObjectStore;
};

function assignmentVideoAudit(input: {
  tx: any;
  actorId: string;
  action: string;
  resourceId: string;
  after: Record<string, unknown>;
  now: Date;
}) {
  return writeAssignmentMediaAudit(input.tx, {
    ...input,
    action: input.action.startsWith('media.')
      ? `assignment.${input.action}`
      : input.action,
  });
}

export async function authorizeAssignmentVideoUpload(
  input: AuthorizeAssignmentVideoUploadInput
): Promise<AssignmentVideoAuthorization> {
  return authorizeDirectVideoUpload({
    actorId: input.actorId,
    scopeType: 'assignment',
    scopeId: input.assignmentId,
    idempotencyScope: `direct-video:assignment:${input.assignmentId}`,
    idempotencyKey: input.idempotencyKey,
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.declaredSizeBytes,
    title: input.filename,
    maxBytes: ASSIGNMENT_MEDIA_TOTAL_BYTES,
    ownerUserId: input.actorId,
    keyFactory: ({ actorId, assetId, extension }) =>
      directVideoObjectKey('assignment', actorId, assetId, extension),
    validateScope: (tx, scopeId) =>
      assertAssignmentActive(tx, scopeId, input.expectedCourseId),
    assertQuota: (tx, quotaInput) =>
      assertAssignmentMediaQuota(tx, {
        actorId: quotaInput.actorId,
        assignmentId: quotaInput.scopeId,
        now: quotaInput.now,
        additionalCount: quotaInput.additionalCount,
        additionalSizeBytes: quotaInput.sizeBytes,
        excludeAssetId: quotaInput.assetId,
      }),
    audit: (auditInput) =>
      assignmentVideoAudit({
        tx: auditInput.tx,
        actorId: auditInput.actorId,
        action: auditInput.action,
        resourceId: auditInput.resourceId,
        after: auditInput.after,
        now: auditInput.now,
      }),
    codes: {
      invalid: 'ASSIGNMENT_MEDIA_INVALID',
      limit: 'ASSIGNMENT_MEDIA_LIMIT',
    },
    now: input.now,
  });
}

export type HeadObjectResult = R2ObjectHead;

export function assertAssignmentVideoObjectMatches(input: {
  head: HeadObjectResult;
  declaredSizeBytes: number | null;
  mimeType: string;
}) {
  return assertDirectVideoObjectMatches(
    input.head,
    input.declaredSizeBytes,
    input.mimeType
  );
}

export async function headAssignmentMediaObject(input: {
  key: string;
  bucketClass?: 'private-business';
  objectStore?: R2ObjectStore;
}): Promise<HeadObjectResult> {
  const metadataHead = input.objectStore?.headObjectMetadata;
  return (metadataHead || headR2Object)({
    bucketClass: input.bucketClass || 'private-business',
    key: input.key,
  });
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

export async function confirmAssignmentVideoUpload(
  input: ConfirmAssignmentVideoUploadInput
) {
  return confirmDirectVideoUpload({
    sessionId: input.sessionId,
    actorId: input.actorId,
    scopeType: 'assignment',
    expectedScopeId: input.assignmentId,
    jobKind: 'video-scan',
    allowAdminOverride: Boolean(input.expectedCourseId),
    canOverrideSession: async (_tx, actorId) =>
      hasPermission(actorId, 'media.write'),
    validateScope: (tx, scopeId) =>
      assertAssignmentActive(tx, scopeId, input.expectedCourseId),
    assertQuota: (tx, quotaInput) =>
      assertAssignmentMediaQuota(tx, {
        actorId: quotaInput.actorId,
        assignmentId: quotaInput.scopeId,
        now: quotaInput.now,
        additionalCount: quotaInput.additionalCount,
        additionalSizeBytes: quotaInput.sizeBytes,
        excludeAssetId: quotaInput.assetId,
      }),
    audit: (auditInput) =>
      assignmentVideoAudit({
        tx: auditInput.tx,
        actorId: auditInput.actorId,
        action: auditInput.action,
        resourceId: auditInput.resourceId,
        after: auditInput.after,
        now: auditInput.now,
      }),
    objectStore: input.objectStore,
    now: input.now,
  });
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
  return cancelDirectVideoUpload({
    sessionId: input.sessionId,
    actorId: input.actorId,
    scopeType: 'assignment',
    expectedScopeId: input.assignmentId,
    allowAdminOverride: Boolean(input.expectedCourseId),
    canOverrideSession: async (_tx, actorId) =>
      hasPermission(actorId, 'media.write'),
    reason: input.reason,
    validateScope: (tx, scopeId) =>
      assertAssignmentActive(tx, scopeId, input.expectedCourseId),
    audit: (auditInput) =>
      assignmentVideoAudit({
        tx: auditInput.tx,
        actorId: auditInput.actorId,
        action: auditInput.action,
        resourceId: auditInput.resourceId,
        after: auditInput.after,
        now: auditInput.now,
      }),
    objectStore: input.objectStore,
    now: input.now,
  });
}

/**
 * 作业端取消处理中任务（media-task-cancel-v1 §2.1）：
 * `POST /api/me/assignments/{assignmentId}/media/{assetId}/cancel-processing`，仅本人
 * （ownerUserId === actorId）。复用管理端同一事务语义与对象清理补偿。
 */
export async function cancelAssignmentMediaProcessing(input: {
  actorId: string;
  assignmentId: string;
  assetId: string;
  reason?: string;
  now?: Date;
}) {
  if (!input.assignmentId.trim() || !input.assetId.trim()) {
    throw assignmentMediaError('VALIDATION_ERROR', '取消参数无效');
  }
  const { asset } = await db().transaction(async (tx: any) => {
    const [asset] = await tx
      .select()
      .from(mediaAsset)
      .where(
        and(
          eq(mediaAsset.id, input.assetId),
          eq(mediaAsset.kind, 'video'),
          eq(mediaAsset.bucketClass, 'private-business'),
          isNull(mediaAsset.deletedAt)
        )
      )
      .limit(1)
      .for('update');
    if (!asset || asset.ownerUserId !== input.actorId) {
      throw assignmentMediaError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    return cancelProcessingMediaAssetInTransaction(tx, {
      asset,
      actorId: input.actorId,
      reason: input.reason,
      now: input.now,
    });
  });
  // 幂等重复取消同样执行对象清理（与删除资产同语义，删除本身幂等）。
  try {
    await deleteMediaAssetStorage(asset);
  } catch (error) {
    await reportMediaStorageCleanupFailure(asset.id, error);
    throw assignmentMediaError(
      'MEDIA_STORAGE_CLEANUP_FAILED',
      '媒体对象清理失败，请重试取消'
    );
  }
  return {
    asset: {
      id: asset.id,
      status: asset.status,
      errorCode: asset.errorCode,
      errorMessage: asset.errorMessage,
    },
  };
}

async function hasActiveMediaJob(tx: any, assetId: string) {
  const [job] = await tx
    .select({ id: mediaJob.id })
    .from(mediaJob)
    .where(
      and(
        eq(mediaJob.assetId, assetId),
        inArray(mediaJob.status, ['pending', 'running'])
      )
    )
    .limit(1);
  return Boolean(job);
}

async function findAssignmentMediaSession(
  tx: any,
  input: { assignmentId: string; assetId: string }
) {
  const [session] = await tx
    .select()
    .from(mediaUploadSession)
    .where(
      and(
        eq(mediaUploadSession.assetId, input.assetId),
        eq(mediaUploadSession.scopeType, 'assignment'),
        eq(mediaUploadSession.scopeId, input.assignmentId)
      )
    )
    .orderBy(desc(mediaUploadSession.createdAt), desc(mediaUploadSession.id))
    .limit(1);
  if (!session) {
    throw assignmentMediaError('NOT_FOUND', '媒体资产不属于当前作业');
  }
  return session;
}

/**
 * 作业域删除作用域校验（assignment-media-lifecycle-fix-v1 §4.1/P1-2）：
 * assignment 查询**不带 deletedAt 过滤**，作业软删后仍允许清理该作业剩余
 * 未绑定媒体；管理端额外校验 courseId 匹配且课程未删（学员端由路由层
 * assertLearnerAssignmentMediaScope 保证课程可访问）。
 */
async function assertAssignmentDeletionScope(
  tx: any,
  input: { assignmentId: string; expectedCourseId?: string }
) {
  const [row] = await tx
    .select({ id: assignment.id, courseId: assignment.courseId })
    .from(assignment)
    .where(eq(assignment.id, input.assignmentId))
    .limit(1);
  if (!row) throw assignmentMediaError('ASSIGNMENT_NOT_FOUND', '作业不存在');
  if (!input.expectedCourseId) return;
  if (row.courseId !== input.expectedCourseId) {
    throw assignmentMediaError('ASSIGNMENT_NOT_FOUND', '作业不存在');
  }
  const [courseRow] = await tx
    .select({ id: course.id })
    .from(course)
    .where(and(eq(course.id, input.expectedCourseId), isNull(course.deletedAt)))
    .limit(1);
  if (!courseRow)
    throw assignmentMediaError('ASSIGNMENT_NOT_FOUND', '作业不存在');
}

export type DeleteAssignmentMediaAssetInput = {
  actorId: string;
  assignmentId: string;
  assetId: string;
  /** 管理端路由传入 courseId；学员端省略。 */
  expectedCourseId?: string;
  /** 管理端允许 media.write 管理员覆盖归属校验（对齐 confirmDirectVideoUpload）。 */
  allowAdminOverride?: boolean;
  now?: Date;
};

/**
 * 作业域媒体删除（assignment-media-lifecycle-fix-v1 §4.1）：仅允许删除未被任何
 * 版本/提交引用的资产，支持 image/video/attachment 三种 kind。
 *
 * 竞态约定（P1-1）：事务内**先对 media_asset 行加 FOR UPDATE**，锁内完成作用域/
 * 归属/active job/引用检查与软删；保存版本与提交侧的 claim 自带
 * `isNull(deletedAt)` 守卫，锁序保证不会出现“新版本/新提交引用已软删资产”。
 *
 * 幂等：已软删资产重复删除返回成功。事务提交后补偿清理对象存储。
 */
export async function deleteAssignmentMediaAsset(
  input: DeleteAssignmentMediaAssetInput
) {
  const now = input.now || new Date();
  // 管理员覆盖判断放事务外：sqlite 单连接事务持锁期间调用 db() 会死锁。
  const canOverride = input.allowAdminOverride
    ? await hasPermission(input.actorId, 'media.write')
    : false;
  let deleted: any;
  await db().transaction(async (tx: any) => {
    // 1) 先锁资产行
    const [asset] = await tx
      .select()
      .from(mediaAsset)
      .where(
        and(
          eq(mediaAsset.id, input.assetId),
          eq(mediaAsset.bucketClass, 'private-business'),
          like(mediaAsset.sourceKey, 'assignment-media/%'),
          isNull(mediaAsset.deletedAt)
        )
      )
      .limit(1)
      .for('update');
    if (!asset) {
      // 幂等：已软删资产重复删除返回成功，并继续补偿清理对象存储。
      const [already] = await tx
        .select({
          id: mediaAsset.id,
          kind: mediaAsset.kind,
          status: mediaAsset.status,
          bucketClass: mediaAsset.bucketClass,
          sourceKey: mediaAsset.sourceKey,
          manifestKey: mediaAsset.manifestKey,
        })
        .from(mediaAsset)
        .where(
          and(
            eq(mediaAsset.id, input.assetId),
            eq(mediaAsset.bucketClass, 'private-business'),
            like(mediaAsset.sourceKey, 'assignment-media/%')
          )
        )
        .limit(1);
      if (already) {
        deleted = already;
        return;
      }
      throw assignmentMediaError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    // 2) 作业作用域（不按 deletedAt 过滤）
    await assertAssignmentDeletionScope(tx, {
      assignmentId: input.assignmentId,
      expectedCourseId: input.expectedCourseId,
    });
    // 3) 上传会话作用域
    const session = await findAssignmentMediaSession(tx, {
      assignmentId: input.assignmentId,
      assetId: asset.id,
    });
    // 4) 归属：非管理员只能删自己上传；media.write 管理员可删作业作用域内未绑定资产
    if (
      !canOverride &&
      (session.actorId !== input.actorId || asset.ownerUserId !== input.actorId)
    ) {
      throw assignmentMediaError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    // 5) active job 拦截（processing 且有任务 → 先取消）
    if (await hasActiveMediaJob(tx, asset.id)) {
      throw assignmentMediaError(
        'MEDIA_ASSET_BUSY',
        '媒体资产正在处理中，请先取消处理'
      );
    }
    // 6) 锁内引用检查
    if (await isAssetReferenced(tx, asset.id)) {
      throw assignmentMediaError(
        'RESOURCE_IN_USE',
        '媒体资产仍被作业版本或提交引用，无法删除'
      );
    }
    // 7) 软删 + 会话置 cancelled + 审计
    const [updated] = await tx
      .update(mediaAsset)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(mediaAsset.id, asset.id), isNull(mediaAsset.deletedAt)))
      .returning();
    if (!updated) {
      throw assignmentMediaError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');
    }
    await tx
      .update(mediaUploadSession)
      .set({ status: 'cancelled', updatedAt: now })
      .where(eq(mediaUploadSession.id, session.id));
    await writeAssignmentMediaAudit(tx, {
      actorId: input.actorId,
      action: 'assignment.media.delete',
      resourceId: input.assignmentId,
      after: {
        assetId: asset.id,
        sessionId: session.id,
        kind: asset.kind,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
      },
      now,
    });
    deleted = updated;
  });
  // 事务提交后补偿清理；失败告警并让客户端可重试（幂等）。
  try {
    await deleteMediaAssetStorage(deleted);
  } catch (error) {
    await reportMediaStorageCleanupFailure(deleted.id, error);
    throw assignmentMediaError(
      'MEDIA_STORAGE_CLEANUP_FAILED',
      '媒体对象清理失败，请重试删除'
    );
  }
  return {
    asset: {
      id: deleted.id,
      status: deleted.status,
    },
  };
}

/**
 * 作业域管理端取消处理中视频（assignment-media-lifecycle-fix-v1 §4.5）：
 * `POST /api/admin/courses/{courseId}/assignments/{assignmentId}/media/{assetId}/cancel-processing`，
 * 权限 `assignments.write`（不要求 media.write，与作业上传对齐）；非管理员只能取消
 * 本人上传，media.write 管理员可取消作业作用域内任意处理中视频。
 */
export async function cancelAdminAssignmentMediaProcessing(input: {
  actorId: string;
  courseId: string;
  assignmentId: string;
  assetId: string;
  reason?: string;
  now?: Date;
}) {
  // 管理员覆盖判断放事务外：sqlite 单连接事务持锁期间调用 db() 会死锁。
  const canOverride = await hasPermission(input.actorId, 'media.write');
  const { asset } = await db().transaction(async (tx: any) => {
    const [asset] = await tx
      .select()
      .from(mediaAsset)
      .where(
        and(
          eq(mediaAsset.id, input.assetId),
          eq(mediaAsset.kind, 'video'),
          eq(mediaAsset.bucketClass, 'private-business'),
          like(mediaAsset.sourceKey, 'assignment-media/%'),
          isNull(mediaAsset.deletedAt)
        )
      )
      .limit(1)
      .for('update');
    if (!asset) {
      throw assignmentMediaError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    await assertAssignmentDeletionScope(tx, {
      assignmentId: input.assignmentId,
      expectedCourseId: input.courseId,
    });
    const session = await findAssignmentMediaSession(tx, {
      assignmentId: input.assignmentId,
      assetId: asset.id,
    });
    if (
      !canOverride &&
      (session.actorId !== input.actorId || asset.ownerUserId !== input.actorId)
    ) {
      throw assignmentMediaError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    return cancelProcessingMediaAssetInTransaction(tx, {
      asset,
      actorId: input.actorId,
      reason: input.reason,
      now: input.now,
    });
  });
  try {
    await deleteMediaAssetStorage(asset);
  } catch (error) {
    await reportMediaStorageCleanupFailure(asset.id, error);
    throw assignmentMediaError(
      'MEDIA_STORAGE_CLEANUP_FAILED',
      '媒体对象清理失败，请重试取消'
    );
  }
  return {
    asset: {
      id: asset.id,
      status: asset.status,
      errorCode: asset.errorCode,
      errorMessage: asset.errorMessage,
    },
  };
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
  const committedSessionDeletedObjectKeys: string[] = [];
  try {
    await db().transaction(async (tx: any) => {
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
        if (session.status === 'pending' && session.kind === 'video') {
          await writeAssignmentMediaAudit(tx, {
            actorId: session.actorId,
            action: 'assignment.media.video.expire',
            resourceId: session.scopeId,
            after: {
              assetId: session.assetId,
              sessionId: session.id,
              status: 'expired',
              errorCode: 'MEDIA_UPLOAD_SESSION_EXPIRED',
            },
            now,
          });
        }
        if (session.assetId) {
          const referenced = await isAssetReferenced(tx, session.assetId);
          if (!referenced) {
            const [asset] = await tx
              .select({
                sourceKey: mediaAsset.sourceKey,
                status: mediaAsset.status,
              })
              .from(mediaAsset)
              .where(
                and(
                  eq(mediaAsset.id, session.assetId),
                  isNull(mediaAsset.deletedAt)
                )
              )
              .limit(1);
            const expiredVideo =
              session.status === 'pending' && session.kind === 'video';
            await tx
              .update(mediaAsset)
              .set(
                expiredVideo
                  ? {
                      status: 'failed',
                      manifestKey: null,
                      errorCode: 'MEDIA_UPLOAD_SESSION_EXPIRED',
                      errorMessage: '上传会话已过期，请重新发起上传',
                      deletedAt: now,
                      updatedAt: now,
                    }
                  : { deletedAt: now, updatedAt: now }
              )
              .where(
                and(
                  eq(mediaAsset.id, session.assetId),
                  isNull(mediaAsset.deletedAt)
                )
              );
            if (asset?.sourceKey || session.sourceKey)
              committedSessionDeletedObjectKeys.push(
                asset?.sourceKey || session.sourceKey
              );
          }
        }
      }
    });
    sessionDeletedObjectKeys.push(...committedSessionDeletedObjectKeys);
  } catch (error) {
    report(error);
  }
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
    const [deleted] = await db()
      .update(mediaAsset)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(mediaAsset.id, asset.id), isNull(mediaAsset.deletedAt)))
      .returning({ id: mediaAsset.id })
      .catch((error: unknown) => {
        report(error);
        return [];
      });
    if (!deleted) continue;
    await objectStore
      .deleteObject({ bucketClass: 'private-business', key: asset.sourceKey })
      .catch(report);
  }
  return { errors };
}
