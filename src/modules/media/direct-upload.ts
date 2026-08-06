import { createHash } from 'node:crypto';
import { and, eq, gt, inArray, isNull, lt, or } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import {
  mediaAsset,
  mediaJob,
  mediaUploadRequest,
  mediaUploadSession,
  role,
  userRole,
} from '@/config/db/schema';
import { writeAuditLogInTransaction } from '@/modules/audit/service';
import { getUuid } from '@/lib/hash';

import {
  issueCosUploadCredentials,
  type CosUploadCredentials,
} from './cos-sts';
import {
  assertKeyBucketClass,
  assignmentMediaObjectKey,
  mediaSourceObjectKey,
} from './keys';
import {
  headR2Object,
  r2ObjectStore,
  type R2ObjectHead,
  type R2ObjectStore,
} from './r2';

export const DIRECT_VIDEO_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const DIRECT_VIDEO_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const DIRECT_VIDEO_LEASE_TTL_MS = 2 * 60 * 1000;
export const DIRECT_VIDEO_STS_TTL_SECONDS = 2 * 60 * 60;

export type DirectVideoScopeType = 'assignment' | 'admin-media';
export type DirectVideoJobKind = 'video-scan' | 'transcode';

export type DirectUploadError = Error & { code: string };

function directUploadError(code: string, message: string): DirectUploadError {
  const error = new Error(message) as DirectUploadError;
  error.code = code;
  return error;
}

export const DIRECT_VIDEO_ERROR_CODES = {
  invalid: 'MEDIA_KIND_INVALID',
  limit: 'MEDIA_SIZE_LIMIT',
  sessionInvalid: 'MEDIA_UPLOAD_SESSION_INVALID',
  sessionExpired: 'MEDIA_UPLOAD_SESSION_EXPIRED',
  confirmMismatch: 'MEDIA_UPLOAD_CONFIRM_MISMATCH',
  sessionCreateFailed: 'MEDIA_UPLOAD_SESSION_CREATE_FAILED',
  jobCreateFailed: 'MEDIA_JOB_CREATE_FAILED',
} as const;

export type DirectVideoValidationCodes = Partial<
  Record<keyof typeof DIRECT_VIDEO_ERROR_CODES, string>
>;

export type DirectVideoMetadata = {
  filename: string;
  mimeType: 'video/mp4' | 'video/webm';
  sizeBytes: number;
  extension: 'mp4' | 'webm';
};

export function directVideoObjectKey(
  scopeType: DirectVideoScopeType,
  actorId: string,
  assetId: string,
  extension: string
) {
  if (scopeType === 'assignment') {
    return assignmentMediaObjectKey(actorId, assetId, extension);
  }
  return mediaSourceObjectKey(assetId, extension);
}

function invalidMetadata(
  codes: DirectVideoValidationCodes,
  message: string
): never {
  throw directUploadError(
    codes.invalid || DIRECT_VIDEO_ERROR_CODES.invalid,
    message
  );
}

export function normalizeDirectVideoMetadata(
  input: {
    filename: unknown;
    mimeType: unknown;
    sizeBytes: unknown;
  },
  options: {
    maxBytes: number;
    codes?: DirectVideoValidationCodes;
  }
): DirectVideoMetadata {
  const codes = options.codes || {};
  if (
    typeof input.filename !== 'string' ||
    typeof input.mimeType !== 'string' ||
    typeof input.sizeBytes !== 'number' ||
    !Number.isSafeInteger(input.sizeBytes)
  ) {
    return invalidMetadata(codes, '视频上传参数无效');
  }

  const filename = input.filename.trim();
  const mimeType = input.mimeType.split(';', 1)[0].trim().toLowerCase();
  if (
    !filename ||
    filename.length > 255 ||
    /[\\/\u0000-\u001f\u007f]/.test(filename)
  ) {
    return invalidMetadata(codes, '视频文件名无效');
  }
  if (input.sizeBytes <= 0) {
    return invalidMetadata(codes, '视频声明大小无效');
  }
  if (input.sizeBytes > options.maxBytes) {
    throw directUploadError(
      codes.limit || DIRECT_VIDEO_ERROR_CODES.limit,
      '视频超过大小限制'
    );
  }

  const extension = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const expectedExtension =
    mimeType === 'video/mp4'
      ? 'mp4'
      : mimeType === 'video/webm'
        ? 'webm'
        : null;
  const normalizedMimeType =
    mimeType === 'video/mp4'
      ? ('video/mp4' as const)
      : mimeType === 'video/webm'
        ? ('video/webm' as const)
        : null;
  if (
    !expectedExtension ||
    !normalizedMimeType ||
    extension !== expectedExtension
  ) {
    return invalidMetadata(codes, '视频 MIME 与扩展名不匹配');
  }

  return {
    filename,
    mimeType: normalizedMimeType,
    sizeBytes: input.sizeBytes,
    extension: expectedExtension,
  };
}

export function assertDirectVideoObjectMatches(
  head: R2ObjectHead,
  declaredSizeBytes: number | null,
  mimeType: string,
  code = DIRECT_VIDEO_ERROR_CODES.confirmMismatch
) {
  if (
    !head.exists ||
    head.sizeBytes === null ||
    declaredSizeBytes === null ||
    head.sizeBytes !== declaredSizeBytes
  ) {
    throw directUploadError(code, 'COS 对象大小与声明不一致');
  }
  const normalizedContentType = head.contentType
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  if (!normalizedContentType || normalizedContentType !== mimeType) {
    throw directUploadError(code, 'COS 对象 Content-Type 与声明不一致');
  }
}

export type DirectVideoUploadGrant = {
  bucket: string;
  region: string;
  credentials: CosUploadCredentials;
  expiresAt: Date;
};

export type DirectVideoAuthorization = DirectVideoUploadGrant & {
  sessionId: string;
  assetId: string;
  key: string;
};

type DirectVideoAuditInput = {
  tx: any;
  actorId: string;
  action: string;
  resourceId: string;
  before?: Record<string, unknown> | null;
  after: Record<string, unknown>;
  now: Date;
};

type DirectVideoScopeContext = {
  actorId: string;
  scopeId: string;
  assetId: string;
  sizeBytes: number;
  now: Date;
};

type DirectVideoUploadRequestMetadata = {
  assetId: string;
  sessionId: string | null;
  key: string;
  scopeType: DirectVideoScopeType;
  scopeId: string;
  bucket: string;
  region: string;
  provider: 'cos';
  mimeType: string;
  sizeBytes: number;
  sessionExpiresAt: string;
};

function requestHash(input: {
  scopeType: DirectVideoScopeType;
  scopeId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  title: string;
}) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        input.scopeType,
        input.scopeId,
        input.filename,
        input.mimeType,
        input.sizeBytes,
        input.title,
      ])
    )
    .digest('hex');
}

function assertIdempotencyKey(value: string) {
  const normalized = value.trim();
  if (!normalized || normalized.length > 191) {
    throw directUploadError('IDEMPOTENCY_CONFLICT', '幂等键无效');
  }
  return normalized;
}

function parseRequestMetadata(value: string | null) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(
      value
    ) as Partial<DirectVideoUploadRequestMetadata>;
    if (
      typeof parsed.assetId !== 'string' ||
      typeof parsed.key !== 'string' ||
      typeof parsed.scopeType !== 'string' ||
      typeof parsed.scopeId !== 'string' ||
      typeof parsed.bucket !== 'string' ||
      typeof parsed.region !== 'string' ||
      parsed.provider !== 'cos' ||
      typeof parsed.mimeType !== 'string' ||
      typeof parsed.sizeBytes !== 'number' ||
      !Number.isSafeInteger(parsed.sizeBytes) ||
      parsed.sizeBytes <= 0 ||
      typeof parsed.sessionExpiresAt !== 'string'
    ) {
      return null;
    }
    return parsed as DirectVideoUploadRequestMetadata;
  } catch {
    return null;
  }
}

function responseMetadata(input: {
  assetId: string;
  sessionId?: string | null;
  key: string;
  scopeType: DirectVideoScopeType;
  scopeId: string;
  grant: DirectVideoUploadGrant;
  mimeType: string;
  sizeBytes: number;
  sessionExpiresAt: Date;
}): DirectVideoUploadRequestMetadata {
  return {
    assetId: input.assetId,
    sessionId: input.sessionId ?? null,
    key: input.key,
    scopeType: input.scopeType,
    scopeId: input.scopeId,
    bucket: input.grant.bucket,
    region: input.grant.region,
    provider: 'cos',
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    sessionExpiresAt: input.sessionExpiresAt.toISOString(),
  };
}

function directUploadIso(value: Date | string | null | undefined) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return new Date(value).toISOString();
  return null;
}

function serializeDirectUploadSession(session: any) {
  return {
    id: session.id,
    assetId: session.assetId,
    kind: session.kind,
    status: session.status,
    originalName: session.originalName,
    mimeType: session.mimeType,
    declaredSizeBytes: session.declaredSizeBytes,
    scopeType: session.scopeType,
    scopeId: session.scopeId,
    expiresAt: directUploadIso(session.expiresAt),
    confirmedAt: directUploadIso(session.confirmedAt),
    errorCode: session.errorCode,
    errorMessage: session.errorMessage,
  };
}

function serializeDirectUploadAsset(asset: any) {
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
    publicUrl: null,
    errorCode: asset.errorCode,
    errorMessage: asset.errorMessage,
    createdAt: directUploadIso(asset.createdAt),
    updatedAt: directUploadIso(asset.updatedAt),
  };
}

function serializeDirectUploadJob(job: any) {
  return {
    id: job.id,
    assetId: job.assetId,
    kind: job.kind,
    status: job.status,
    attempts: job.attempts,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    startedAt: directUploadIso(job.startedAt),
    finishedAt: directUploadIso(job.finishedAt),
    createdAt: directUploadIso(job.createdAt),
  };
}

function asDate(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw directUploadError('MEDIA_UPLOAD_SESSION_INVALID', '上传会话时间无效');
  }
  return date;
}

function stableStorageError(error: unknown): DirectUploadError {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'COS_UPLOAD_FORBIDDEN') {
    return directUploadError('COS_UPLOAD_FORBIDDEN', 'COS 对象访问被拒绝');
  }
  if (code === 'MEDIA_STORAGE_UNAVAILABLE') {
    return directUploadError('MEDIA_STORAGE_UNAVAILABLE', '对象存储暂不可用');
  }
  return directUploadError('MEDIA_STORAGE_UNAVAILABLE', '对象存储暂不可用');
}

function safeFailureMessage(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  switch (code) {
    case 'COS_UPLOAD_FORBIDDEN':
      return 'COS 对象访问被拒绝';
    case 'MEDIA_STORAGE_UNAVAILABLE':
      return '对象存储暂不可用';
    case 'MEDIA_UPLOAD_CONFIRM_MISMATCH':
      return 'COS 对象与上传声明不一致';
    case 'MEDIA_UPLOAD_SESSION_EXPIRED':
      return '上传会话已过期';
    default:
      return '视频上传处理失败，请重新发起上传';
  }
}

async function isActiveAdministrator(tx: any, actorId: string, now: Date) {
  const [row] = await tx
    .select({ id: userRole.id })
    .from(userRole)
    .innerJoin(role, eq(role.id, userRole.roleId))
    .where(
      and(
        eq(userRole.userId, actorId),
        eq(role.name, 'admin'),
        eq(role.status, 'active'),
        or(isNull(userRole.expiresAt), gt(userRole.expiresAt, now))
      )
    )
    .limit(1);
  return Boolean(row);
}

async function defaultCosGrant(input: {
  key: string;
  mimeType: string;
  now: Date;
}): Promise<DirectVideoUploadGrant> {
  const bucket = envConfigs.cos_bucket.trim();
  const region = envConfigs.cos_region.trim();
  const privateBucket = envConfigs.r2_private_bucket.trim();
  const privateRegion = envConfigs.r2_private_region.trim();
  if (
    !bucket ||
    !region ||
    !privateBucket ||
    bucket !== privateBucket ||
    !privateRegion ||
    region !== privateRegion
  ) {
    throw directUploadError(
      'COS_STS_UNAVAILABLE',
      'COS_BUCKET、COS_REGION 必须与私有业务 Bucket 配置一致'
    );
  }

  let issued: Awaited<ReturnType<typeof issueCosUploadCredentials>>;
  try {
    issued = await issueCosUploadCredentials({
      bucket,
      region,
      key: input.key,
      durationSeconds: DIRECT_VIDEO_STS_TTL_SECONDS,
      now: input.now,
    });
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 'COS_STS_UNAVAILABLE') {
      throw error;
    }
    throw directUploadError(
      'COS_STS_UNAVAILABLE',
      'COS 临时凭据签发失败，请检查 COS 配置后重试'
    );
  }
  return {
    bucket,
    region,
    credentials: issued.credentials,
    expiresAt: issued.expiredAt,
  };
}

export type AuthorizeDirectVideoUploadInput = {
  actorId: string;
  scopeType: DirectVideoScopeType;
  scopeId?: string;
  scopeIdForAsset?: (assetId: string) => string;
  idempotencyScope?: string;
  idempotencyKey?: string;
  filename: unknown;
  mimeType: unknown;
  sizeBytes: unknown;
  title: string;
  maxBytes: number;
  ownerUserId: string | null;
  keyFactory: (input: {
    actorId: string;
    assetId: string;
    extension: string;
  }) => string;
  validateScope: (tx: any, scopeId: string) => Promise<void>;
  assertQuota?: (
    tx: any,
    input: DirectVideoScopeContext & { additionalCount: 1 }
  ) => Promise<void>;
  audit: (input: DirectVideoAuditInput) => Promise<void>;
  createGrant?: (input: {
    key: string;
    mimeType: string;
    now: Date;
  }) => Promise<DirectVideoUploadGrant>;
  codes?: DirectVideoValidationCodes;
  now?: Date;
};

async function claimDirectUploadRequest(input: {
  actorId: string;
  endpointScope: string;
  idempotencyKey: string;
  requestHash: string;
  metadata: DirectVideoUploadRequestMetadata;
  now: Date;
  validateScope: (tx: any, scopeId: string) => Promise<void>;
  assertQuota?: AuthorizeDirectVideoUploadInput['assertQuota'];
}) {
  return db().transaction(async (tx: any) => {
    const [existing] = await tx
      .select()
      .from(mediaUploadRequest)
      .where(
        and(
          eq(mediaUploadRequest.actorId, input.actorId),
          eq(mediaUploadRequest.endpointScope, input.endpointScope),
          eq(mediaUploadRequest.idempotencyKey, input.idempotencyKey)
        )
      )
      .limit(1)
      .for('update');

    if (existing && asDate(existing.expiresAt) > input.now) {
      if (existing.requestHash !== input.requestHash) {
        throw directUploadError(
          'IDEMPOTENCY_CONFLICT',
          '幂等键已用于其他视频上传'
        );
      }
      if (existing.status === 'succeeded') {
        const replay = parseRequestMetadata(existing.responseJson);
        if (!replay?.sessionId) {
          throw directUploadError(
            'MEDIA_UPLOAD_SESSION_INVALID',
            '幂等上传结果无效'
          );
        }
        await input.validateScope(tx, replay.scopeId);
        return { state: 'replay' as const, metadata: replay };
      }
      if (
        existing.status === 'processing' &&
        existing.leaseExpiresAt &&
        asDate(existing.leaseExpiresAt) > input.now
      ) {
        throw directUploadError(
          'MEDIA_UPLOAD_IN_PROGRESS',
          '相同视频上传仍在处理中'
        );
      }
    }

    await input.validateScope(tx, input.metadata.scopeId);
    if (input.assertQuota) {
      await input.assertQuota(tx, {
        actorId: input.actorId,
        scopeId: input.metadata.scopeId,
        assetId: input.metadata.assetId,
        sizeBytes: input.metadata.sizeBytes,
        now: input.now,
        additionalCount: 1,
      });
    }

    const leaseExpiresAt = new Date(
      input.now.getTime() + DIRECT_VIDEO_LEASE_TTL_MS
    );
    const expiresAt = new Date(
      input.now.getTime() + DIRECT_VIDEO_IDEMPOTENCY_TTL_MS
    );
    const values = {
      actorId: input.actorId,
      endpointScope: input.endpointScope,
      idempotencyKey: input.idempotencyKey,
      preflightHash: null,
      requestHash: input.requestHash,
      kind: 'video' as const,
      status: 'processing' as const,
      responseStatus: null,
      responseJson: JSON.stringify(input.metadata),
      leaseExpiresAt,
      expiresAt,
      updatedAt: input.now,
    };
    if (existing) {
      await tx
        .update(mediaUploadRequest)
        .set(values)
        .where(eq(mediaUploadRequest.id, existing.id));
      return { state: 'claimed' as const, requestId: existing.id };
    }
    const requestId = getUuid();
    await tx.insert(mediaUploadRequest).values({
      id: requestId,
      ...values,
      createdAt: input.now,
    });
    return { state: 'claimed' as const, requestId };
  });
}

async function markDirectUploadRequestFailed(requestId: string, now: Date) {
  await db()
    .update(mediaUploadRequest)
    .set({
      status: 'failed',
      responseStatus: 503,
      responseJson: null,
      leaseExpiresAt: null,
      updatedAt: now,
    })
    .where(eq(mediaUploadRequest.id, requestId));
}

async function loadDirectSession(input: {
  sessionId: string;
  actorId: string;
  scopeType: DirectVideoScopeType;
  expectedScopeId?: string;
  allowAdminOverride: boolean;
  canOverrideSession?: (
    tx: any,
    actorId: string,
    now: Date
  ) => Promise<boolean>;
  now: Date;
  validateScope: (tx: any, scopeId: string) => Promise<void>;
}) {
  return db().transaction(async (tx: any) => {
    const [session] = await tx
      .select()
      .from(mediaUploadSession)
      .where(eq(mediaUploadSession.id, input.sessionId))
      .limit(1);
    if (!session) {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '上传会话不存在'
      );
    }
    if (
      session.kind !== 'video' ||
      session.bucketClass !== 'private-business' ||
      session.scopeType !== input.scopeType ||
      !session.assetId ||
      (input.expectedScopeId && session.scopeId !== input.expectedScopeId)
    ) {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '上传会话作用域无效'
      );
    }
    if (session.actorId !== input.actorId) {
      const canOverride = input.canOverrideSession
        ? await input.canOverrideSession(tx, input.actorId, input.now)
        : await isActiveAdministrator(tx, input.actorId, input.now);
      if (!input.allowAdminOverride || !canOverride) {
        throw directUploadError('FORBIDDEN', '无权操作该上传会话');
      }
    }
    await input.validateScope(tx, session.scopeId);
    const [asset] = await tx
      .select()
      .from(mediaAsset)
      .where(eq(mediaAsset.id, session.assetId))
      .limit(1);
    if (
      !asset ||
      asset.kind !== 'video' ||
      asset.bucketClass !== 'private-business' ||
      asset.deletedAt ||
      asset.sourceKey !== session.sourceKey ||
      (session.scopeType === 'admin-media' && session.scopeId !== asset.id) ||
      (session.status === 'pending' && asset.status !== 'processing')
    ) {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '上传会话对应的媒体资产无效'
      );
    }
    return { session, asset };
  });
}

function getHeadObject(input: {
  objectStore?: R2ObjectStore;
  headObject?: (input: {
    bucketClass: 'private-business';
    key: string;
  }) => Promise<R2ObjectHead>;
}) {
  if (input.headObject) return input.headObject;
  const metadataHead = input.objectStore?.headObjectMetadata;
  if (metadataHead) return metadataHead;
  return headR2Object;
}

async function settleDirectUploadFailure(input: {
  session: any;
  actorId: string;
  status: 'failed' | 'expired';
  error: unknown;
  now: Date;
  objectStore: Pick<R2ObjectStore, 'deleteObject'>;
  audit: (input: DirectVideoAuditInput) => Promise<void>;
}) {
  const code =
    typeof (input.error as { code?: unknown } | null)?.code === 'string'
      ? (input.error as { code: string }).code ||
        DIRECT_VIDEO_ERROR_CODES.confirmMismatch
      : DIRECT_VIDEO_ERROR_CODES.confirmMismatch;
  const settled = await db().transaction(async (tx: any) => {
    const [session] = await tx
      .update(mediaUploadSession)
      .set({
        status: input.status,
        errorCode: code,
        errorMessage: safeFailureMessage(input.error),
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mediaUploadSession.id, input.session.id),
          eq(mediaUploadSession.status, 'pending')
        )
      )
      .returning();
    if (!session) return false;

    await tx
      .update(mediaAsset)
      .set({
        status: 'failed',
        manifestKey: null,
        errorCode: code,
        errorMessage: safeFailureMessage(input.error),
        deletedAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mediaAsset.id, input.session.assetId),
          eq(mediaAsset.status, 'processing'),
          isNull(mediaAsset.deletedAt)
        )
      );
    await input.audit({
      tx,
      actorId: input.actorId,
      action: 'media.video.confirm_failed',
      resourceId: input.session.scopeId,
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

export type CleanupExpiredDirectVideoUploadsInput = {
  scopeType: DirectVideoScopeType;
  now?: Date;
  objectStore?: Pick<R2ObjectStore, 'deleteObject'>;
  audit: (input: DirectVideoAuditInput) => Promise<void>;
  onError?: (error: unknown) => void;
};

/**
 * Expires unconfirmed direct-video sessions. Database state is committed
 * before source-object deletion so a storage outage can be retried safely.
 */
export async function cleanupExpiredDirectVideoUploads(
  input: CleanupExpiredDirectVideoUploadsInput
) {
  const now = input.now || new Date();
  const objectStore = input.objectStore || r2ObjectStore;
  const errors: unknown[] = [];
  const sourceObjects: Array<{ assetId: string | null; key: string }> = [];
  const report = (error: unknown) => {
    errors.push(error);
    input.onError?.(error);
  };

  try {
    const committedSourceObjects: Array<{
      assetId: string | null;
      key: string;
    }> = [];
    await db().transaction(async (tx: any) => {
      const sessions = await tx
        .select()
        .from(mediaUploadSession)
        .where(
          and(
            eq(mediaUploadSession.kind, 'video'),
            eq(mediaUploadSession.bucketClass, 'private-business'),
            eq(mediaUploadSession.scopeType, input.scopeType),
            eq(mediaUploadSession.status, 'pending'),
            lt(mediaUploadSession.expiresAt, now)
          )
        )
        .limit(500)
        .for('update');

      for (const session of sessions) {
        const [expiredSession] = await tx
          .update(mediaUploadSession)
          .set({
            status: 'expired',
            errorCode: DIRECT_VIDEO_ERROR_CODES.sessionExpired,
            errorMessage: '上传会话已过期，请重新发起上传',
            updatedAt: now,
          })
          .where(
            and(
              eq(mediaUploadSession.id, session.id),
              eq(mediaUploadSession.status, 'pending')
            )
          )
          .returning({ id: mediaUploadSession.id });
        if (!expiredSession) continue;

        if (session.assetId) {
          await tx
            .update(mediaAsset)
            .set({
              status: 'failed',
              manifestKey: null,
              errorCode: DIRECT_VIDEO_ERROR_CODES.sessionExpired,
              errorMessage: '上传会话已过期，请重新发起上传',
              deletedAt: now,
              updatedAt: now,
            })
            .where(
              and(
                eq(mediaAsset.id, session.assetId),
                eq(mediaAsset.kind, 'video'),
                eq(mediaAsset.bucketClass, 'private-business'),
                eq(mediaAsset.sourceKey, session.sourceKey),
                isNull(mediaAsset.deletedAt)
              )
            );
        }
        committedSourceObjects.push({
          assetId: session.assetId,
          key: session.sourceKey,
        });
        await input.audit({
          tx,
          actorId: session.actorId,
          action: 'media.video.expire',
          resourceId: session.scopeId,
          after: {
            assetId: session.assetId,
            sessionId: session.id,
            status: 'expired',
            errorCode: DIRECT_VIDEO_ERROR_CODES.sessionExpired,
          },
          now,
        });
      }
    });
    sourceObjects.push(...committedSourceObjects);
  } catch (error) {
    report(error);
  }

  const deletedAssetIds: string[] = [];
  for (const sourceObject of sourceObjects) {
    try {
      await objectStore.deleteObject({
        bucketClass: 'private-business',
        key: sourceObject.key,
      });
      if (sourceObject.assetId) deletedAssetIds.push(sourceObject.assetId);
    } catch (error) {
      report(error);
    }
  }
  return { errors, deletedAssetIds };
}

export async function authorizeDirectVideoUpload(
  input: AuthorizeDirectVideoUploadInput
): Promise<DirectVideoAuthorization> {
  const now = input.now || new Date();
  const metadata = normalizeDirectVideoMetadata(
    {
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
    },
    { maxBytes: input.maxBytes, codes: input.codes }
  );
  const title = input.title.trim();
  if (!title || title.length > 255) {
    throw directUploadError(
      input.codes?.invalid || DIRECT_VIDEO_ERROR_CODES.invalid,
      '视频标题无效'
    );
  }
  if (!Number.isFinite(now.getTime())) {
    throw directUploadError(
      input.codes?.invalid || DIRECT_VIDEO_ERROR_CODES.invalid,
      '时间无效'
    );
  }

  const assetId = getUuid();
  const scopeId = input.scopeId || input.scopeIdForAsset?.(assetId) || assetId;
  const requestScopeId =
    input.scopeId || (input.scopeType === 'admin-media' ? '' : scopeId);
  const key = input.keyFactory({
    actorId: input.actorId,
    assetId,
    extension: metadata.extension,
  });
  assertKeyBucketClass(key, 'private-business');
  const sessionExpiresAt = new Date(
    now.getTime() + DIRECT_VIDEO_SESSION_TTL_MS
  );
  const idempotencyKey = assertIdempotencyKey(
    input.idempotencyKey?.trim() ||
      `auto-${requestHash({
        scopeType: input.scopeType,
        scopeId: requestScopeId,
        filename: metadata.filename,
        mimeType: metadata.mimeType,
        sizeBytes: metadata.sizeBytes,
        title,
      })}`
  );
  const uploadRequestHash = requestHash({
    scopeType: input.scopeType,
    scopeId: requestScopeId,
    filename: metadata.filename,
    mimeType: metadata.mimeType,
    sizeBytes: metadata.sizeBytes,
    title,
  });
  const endpointScope =
    input.idempotencyScope || `direct-video:${input.scopeType}:${scopeId}`;
  const pendingMetadata: DirectVideoUploadRequestMetadata = {
    assetId,
    sessionId: null,
    key,
    scopeType: input.scopeType,
    scopeId,
    bucket: '',
    region: '',
    provider: 'cos',
    mimeType: metadata.mimeType,
    sizeBytes: metadata.sizeBytes,
    sessionExpiresAt: sessionExpiresAt.toISOString(),
  };

  const claim = await claimDirectUploadRequest({
    actorId: input.actorId,
    endpointScope,
    idempotencyKey,
    requestHash: uploadRequestHash,
    metadata: pendingMetadata,
    now,
    validateScope: input.validateScope,
    assertQuota: input.assertQuota
      ? async (tx, quotaInput) =>
          input.assertQuota!(tx, {
            ...quotaInput,
            sizeBytes: metadata.sizeBytes,
          })
      : undefined,
  });

  if (claim.state === 'replay') {
    const replayGrant = await (input.createGrant || defaultCosGrant)({
      key: claim.metadata.key,
      mimeType: claim.metadata.mimeType,
      now,
    });
    const replay = await loadDirectSession({
      sessionId: claim.metadata.sessionId!,
      actorId: input.actorId,
      scopeType: input.scopeType,
      expectedScopeId:
        input.scopeType === 'assignment' ? scopeId : claim.metadata.assetId,
      allowAdminOverride: false,
      now,
      validateScope: input.validateScope,
    });
    if (
      replay.session.sourceKey !== claim.metadata.key ||
      replay.session.assetId !== claim.metadata.assetId ||
      (input.scopeType === 'admin-media' &&
        replay.session.scopeId !== replay.session.assetId) ||
      asDate(replay.session.expiresAt) <= now
    ) {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '幂等上传会话结果无效'
      );
    }
    return {
      ...replayGrant,
      sessionId: replay.session.id,
      assetId: replay.asset.id,
      key: replay.session.sourceKey,
    };
  }

  let grant: DirectVideoUploadGrant;
  try {
    grant = await (input.createGrant || defaultCosGrant)({
      key,
      mimeType: metadata.mimeType,
      now,
    });
  } catch (error) {
    await markDirectUploadRequestFailed(claim.requestId, now).catch(
      () => undefined
    );
    throw error;
  }
  if (!grant.expiresAt || grant.expiresAt <= now) {
    await markDirectUploadRequestFailed(claim.requestId, now).catch(
      () => undefined
    );
    throw directUploadError(
      'COS_STS_UNAVAILABLE',
      'COS 临时凭据签发失败，请检查 COS 配置后重试'
    );
  }

  try {
    const result = await db().transaction(async (tx: any) => {
      await input.validateScope(tx, scopeId);
      if (input.assertQuota) {
        await input.assertQuota(tx, {
          actorId: input.actorId,
          scopeId,
          assetId,
          sizeBytes: metadata.sizeBytes,
          now,
          additionalCount: 1,
        });
      }
      const [asset] = await tx
        .insert(mediaAsset)
        .values({
          id: assetId,
          kind: 'video',
          bucketClass: 'private-business',
          title,
          sourceKey: key,
          manifestKey: null,
          originalName: metadata.filename,
          mimeType: metadata.mimeType,
          sha256: null,
          createdBy: input.actorId,
          ownerUserId: input.ownerUserId,
          pendingExpiresAt: sessionExpiresAt,
          status: 'processing',
          errorCode: null,
          errorMessage: null,
          durationSeconds: null,
          sizeBytes: metadata.sizeBytes,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!asset) {
        throw directUploadError(
          input.codes?.sessionCreateFailed ||
            DIRECT_VIDEO_ERROR_CODES.sessionCreateFailed,
          '视频媒体资产创建失败'
        );
      }
      const sessionId = getUuid();
      const [session] = await tx
        .insert(mediaUploadSession)
        .values({
          id: sessionId,
          actorId: input.actorId,
          kind: 'video',
          assetId,
          bucketClass: 'private-business',
          sourceKey: key,
          originalName: metadata.filename,
          mimeType: metadata.mimeType,
          declaredSizeBytes: metadata.sizeBytes,
          status: 'pending',
          uploadId: null,
          scopeType: input.scopeType,
          scopeId,
          expiresAt: sessionExpiresAt,
          confirmedAt: null,
          errorCode: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!session) {
        throw directUploadError(
          input.codes?.sessionCreateFailed ||
            DIRECT_VIDEO_ERROR_CODES.sessionCreateFailed,
          '上传会话创建失败'
        );
      }
      const response = responseMetadata({
        assetId,
        sessionId: session.id,
        key,
        scopeType: input.scopeType,
        scopeId,
        grant,
        mimeType: metadata.mimeType,
        sizeBytes: metadata.sizeBytes,
        sessionExpiresAt,
      });
      const [request] = await tx
        .update(mediaUploadRequest)
        .set({
          status: 'succeeded',
          responseStatus: 200,
          responseJson: JSON.stringify(response),
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(mediaUploadRequest.id, claim.requestId),
            eq(mediaUploadRequest.status, 'processing')
          )
        )
        .returning({ id: mediaUploadRequest.id });
      if (!request) {
        throw directUploadError(
          'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
          '视频授权幂等状态已变化'
        );
      }
      await input.audit({
        tx,
        actorId: input.actorId,
        action: 'media.video.authorize',
        resourceId: scopeId,
        after: {
          assetId,
          sessionId: session.id,
          scopeType: input.scopeType,
          mimeType: metadata.mimeType,
          sizeBytes: metadata.sizeBytes,
        },
        now,
      });
      return { asset, session };
    });
    return {
      ...grant,
      sessionId: result.session.id,
      assetId: result.asset.id,
      key,
    };
  } catch (error) {
    await markDirectUploadRequestFailed(claim.requestId, now).catch(
      () => undefined
    );
    throw error;
  }
}

export type ConfirmDirectVideoUploadInput = {
  sessionId: string;
  actorId: string;
  scopeType: DirectVideoScopeType;
  expectedScopeId?: string;
  jobKind: DirectVideoJobKind;
  allowAdminOverride?: boolean;
  canOverrideSession?: (
    tx: any,
    actorId: string,
    now: Date
  ) => Promise<boolean>;
  validateScope: (tx: any, scopeId: string) => Promise<void>;
  assertQuota?: (
    tx: any,
    input: DirectVideoScopeContext & { additionalCount: 1 }
  ) => Promise<void>;
  audit: (input: DirectVideoAuditInput) => Promise<void>;
  objectStore?: R2ObjectStore;
  headObject?: (input: {
    bucketClass: 'private-business';
    key: string;
  }) => Promise<R2ObjectHead>;
  now?: Date;
};

export async function confirmDirectVideoUpload(
  input: ConfirmDirectVideoUploadInput
) {
  const now = input.now || new Date();
  const objectStore = input.objectStore || r2ObjectStore;
  const current = await loadDirectSession({
    sessionId: input.sessionId,
    actorId: input.actorId,
    scopeType: input.scopeType,
    expectedScopeId: input.expectedScopeId,
    allowAdminOverride: input.allowAdminOverride ?? false,
    canOverrideSession: input.canOverrideSession,
    now,
    validateScope: input.validateScope,
  });
  if (
    current.session.status === 'cancelled' ||
    current.session.status === 'failed' ||
    current.session.status === 'expired'
  ) {
    throw directUploadError(
      current.session.status === 'expired'
        ? DIRECT_VIDEO_ERROR_CODES.sessionExpired
        : DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
      '上传会话已失效，请重新发起上传'
    );
  }
  if (
    current.session.status === 'pending' &&
    asDate(current.session.expiresAt) <= now
  ) {
    const expired = directUploadError(
      DIRECT_VIDEO_ERROR_CODES.sessionExpired,
      '上传会话已过期，请重新发起上传'
    );
    await settleDirectUploadFailure({
      session: current.session,
      actorId: input.actorId,
      status: 'expired',
      error: expired,
      now,
      objectStore,
      audit: input.audit,
    });
    throw expired;
  }

  let head: R2ObjectHead | null = null;
  if (current.session.status === 'pending') {
    try {
      const raw = await getHeadObject({
        objectStore,
        headObject: input.headObject,
      })({
        bucketClass: 'private-business',
        key: current.session.sourceKey,
      });
      head =
        typeof raw === 'boolean'
          ? { exists: raw, sizeBytes: null, contentType: null }
          : raw;
      assertDirectVideoObjectMatches(
        head,
        current.session.declaredSizeBytes,
        current.session.mimeType
      );
    } catch (error) {
      const normalized =
        (error as { code?: unknown } | null)?.code ===
        DIRECT_VIDEO_ERROR_CODES.confirmMismatch
          ? error
          : stableStorageError(error);
      if (current.session.status === 'pending') {
        await settleDirectUploadFailure({
          session: current.session,
          actorId: input.actorId,
          status: 'failed',
          error: normalized,
          now,
          objectStore,
          audit: input.audit,
        });
      }
      throw normalized;
    }
  }

  try {
    const result = await db().transaction(async (tx: any) => {
      const [session] = await tx
        .select()
        .from(mediaUploadSession)
        .where(eq(mediaUploadSession.id, input.sessionId))
        .limit(1)
        .for('update');
      if (!session) {
        throw directUploadError(
          DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
          '上传会话不存在'
        );
      }
      if (
        session.kind !== 'video' ||
        session.bucketClass !== 'private-business' ||
        session.scopeType !== input.scopeType ||
        !session.assetId ||
        (input.expectedScopeId && session.scopeId !== input.expectedScopeId)
      ) {
        throw directUploadError(
          DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
          '上传会话作用域无效'
        );
      }
      if (session.actorId !== input.actorId) {
        const canOverride = input.canOverrideSession
          ? await input.canOverrideSession(tx, input.actorId, now)
          : await isActiveAdministrator(tx, input.actorId, now);
        if (!input.allowAdminOverride || !canOverride) {
          throw directUploadError('FORBIDDEN', '无权操作该上传会话');
        }
      }
      await input.validateScope(tx, session.scopeId);
      const [asset] = await tx
        .select()
        .from(mediaAsset)
        .where(eq(mediaAsset.id, session.assetId))
        .limit(1)
        .for('update');
      if (
        !asset ||
        asset.kind !== 'video' ||
        asset.bucketClass !== 'private-business' ||
        asset.deletedAt ||
        asset.sourceKey !== session.sourceKey ||
        (session.scopeType === 'admin-media' && session.scopeId !== asset.id) ||
        (session.status === 'pending' && asset.status !== 'processing')
      ) {
        throw directUploadError(
          DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
          '上传会话对应的媒体资产无效'
        );
      }
      if (session.status === 'completed') {
        const [job] = await tx
          .select()
          .from(mediaJob)
          .where(eq(mediaJob.assetId, asset.id))
          .orderBy(mediaJob.createdAt, mediaJob.id)
          .limit(1);
        if (!job) {
          throw directUploadError(
            DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
            '上传任务不存在'
          );
        }
        return { session, asset, job };
      }
      if (session.status !== 'pending') {
        throw directUploadError(
          DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
          '上传会话状态已变化'
        );
      }
      if (asDate(session.expiresAt) <= now) {
        throw directUploadError(
          DIRECT_VIDEO_ERROR_CODES.sessionExpired,
          '上传会话已过期，请重新发起上传'
        );
      }
      if (!head) {
        throw directUploadError(
          DIRECT_VIDEO_ERROR_CODES.confirmMismatch,
          'COS 对象确认失败'
        );
      }
      let confirmedAsset = asset;
      if (input.scopeType === 'admin-media') {
        const [updatedAsset] = await tx
          .update(mediaAsset)
          .set({ pendingExpiresAt: null, updatedAt: now })
          .where(
            and(
              eq(mediaAsset.id, asset.id),
              eq(mediaAsset.status, 'processing'),
              isNull(mediaAsset.deletedAt)
            )
          )
          .returning();
        if (!updatedAsset) {
          throw directUploadError(
            DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
            '媒体资产状态已变化'
          );
        }
        confirmedAsset = updatedAsset;
      }
      if (input.assertQuota) {
        await input.assertQuota(tx, {
          actorId: session.actorId,
          scopeId: session.scopeId,
          assetId: asset.id,
          sizeBytes: head.sizeBytes || 0,
          now,
          additionalCount: 1,
        });
      }
      const [activeJob] = await tx
        .select()
        .from(mediaJob)
        .where(
          and(
            eq(mediaJob.assetId, asset.id),
            inArray(mediaJob.status, ['pending', 'running'])
          )
        )
        .orderBy(mediaJob.createdAt, mediaJob.id)
        .limit(1)
        .for('update');
      const job =
        activeJob ||
        (
          await tx
            .insert(mediaJob)
            .values({
              id: getUuid(),
              assetId: asset.id,
              kind: input.jobKind,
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
            .returning()
        )[0];
      if (!job) {
        throw directUploadError(
          DIRECT_VIDEO_ERROR_CODES.jobCreateFailed,
          '视频任务创建失败'
        );
      }
      const [updatedSession] = await tx
        .update(mediaUploadSession)
        .set({ status: 'completed', confirmedAt: now, updatedAt: now })
        .where(
          and(
            eq(mediaUploadSession.id, session.id),
            eq(mediaUploadSession.status, 'pending')
          )
        )
        .returning();
      if (!updatedSession) {
        throw directUploadError(
          DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
          '上传会话状态已变化'
        );
      }
      await input.audit({
        tx,
        actorId: input.actorId,
        action: 'media.video.confirm',
        resourceId: session.scopeId,
        after: {
          assetId: asset.id,
          sessionId: session.id,
          jobId: job.id,
          jobKind: job.kind,
          status: 'processing',
          sizeBytes: head.sizeBytes,
        },
        now,
      });
      return { session: updatedSession, asset: confirmedAsset, job };
    });
    return {
      session: serializeDirectUploadSession(result.session),
      asset: serializeDirectUploadAsset(result.asset),
      job: serializeDirectUploadJob(result.job),
    };
  } catch (error) {
    if (
      (error as { code?: unknown } | null)?.code ===
      DIRECT_VIDEO_ERROR_CODES.sessionExpired
    ) {
      await settleDirectUploadFailure({
        session: current.session,
        actorId: input.actorId,
        status: 'expired',
        error,
        now,
        objectStore,
        audit: input.audit,
      });
    } else if (current.session.status === 'pending') {
      await settleDirectUploadFailure({
        session: current.session,
        actorId: input.actorId,
        status: 'failed',
        error,
        now,
        objectStore,
        audit: input.audit,
      });
    }
    throw error;
  }
}

export type CancelDirectVideoUploadInput = {
  sessionId: string;
  actorId: string;
  scopeType: DirectVideoScopeType;
  expectedScopeId?: string;
  allowAdminOverride?: boolean;
  canOverrideSession?: (
    tx: any,
    actorId: string,
    now: Date
  ) => Promise<boolean>;
  reason?: string;
  validateScope: (tx: any, scopeId: string) => Promise<void>;
  audit: (input: DirectVideoAuditInput) => Promise<void>;
  objectStore?: Pick<R2ObjectStore, 'deleteObject'>;
  now?: Date;
};

export async function cancelDirectVideoUpload(
  input: CancelDirectVideoUploadInput
) {
  const now = input.now || new Date();
  const objectStore = input.objectStore || r2ObjectStore;
  const result = await db().transaction(async (tx: any) => {
    const [session] = await tx
      .select()
      .from(mediaUploadSession)
      .where(eq(mediaUploadSession.id, input.sessionId))
      .limit(1)
      .for('update');
    if (!session) {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '上传会话不存在'
      );
    }
    if (
      session.kind !== 'video' ||
      session.bucketClass !== 'private-business' ||
      session.scopeType !== input.scopeType ||
      !session.assetId ||
      (input.expectedScopeId && session.scopeId !== input.expectedScopeId)
    ) {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '上传会话作用域无效'
      );
    }
    if (session.actorId !== input.actorId) {
      const canOverride = input.canOverrideSession
        ? await input.canOverrideSession(tx, input.actorId, now)
        : await isActiveAdministrator(tx, input.actorId, now);
      if (!input.allowAdminOverride || !canOverride) {
        throw directUploadError('FORBIDDEN', '无权操作该上传会话');
      }
    }
    await input.validateScope(tx, session.scopeId);
    const [asset] = await tx
      .select()
      .from(mediaAsset)
      .where(eq(mediaAsset.id, session.assetId))
      .limit(1)
      .for('update');
    if (
      !asset ||
      asset.kind !== 'video' ||
      asset.bucketClass !== 'private-business' ||
      asset.sourceKey !== session.sourceKey ||
      (session.scopeType === 'admin-media' && session.scopeId !== asset.id)
    ) {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '上传会话对应的媒体资产无效'
      );
    }
    if (session.status === 'completed') {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '已完成的上传不能取消'
      );
    }
    if (session.status === 'cancelled') {
      return { session, sourceKey: session.sourceKey };
    }
    if (session.status === 'failed' || session.status === 'expired') {
      return { session, sourceKey: session.sourceKey };
    }
    const expired = asDate(session.expiresAt) <= now;
    const terminalCode = expired
      ? DIRECT_VIDEO_ERROR_CODES.sessionExpired
      : 'USER_CANCELLED';
    const terminalMessage = expired
      ? '上传会话已过期，请重新发起上传'
      : input.reason?.trim().slice(0, 500) || null;
    const [updatedSession] = await tx
      .update(mediaUploadSession)
      .set({
        status: expired ? 'expired' : 'cancelled',
        errorCode: terminalCode,
        errorMessage: terminalMessage,
        updatedAt: now,
      })
      .where(
        and(
          eq(mediaUploadSession.id, session.id),
          eq(mediaUploadSession.status, 'pending')
        )
      )
      .returning();
    if (!updatedSession) {
      throw directUploadError(
        DIRECT_VIDEO_ERROR_CODES.sessionInvalid,
        '上传会话状态已变化'
      );
    }
    await tx
      .update(mediaAsset)
      .set({
        status: 'failed',
        manifestKey: null,
        errorCode: terminalCode,
        errorMessage: terminalMessage,
        deletedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(mediaAsset.id, session.assetId),
          eq(mediaAsset.status, 'processing'),
          isNull(mediaAsset.deletedAt)
        )
      );
    await input.audit({
      tx,
      actorId: input.actorId,
      action: expired ? 'media.video.expire' : 'media.video.cancel',
      resourceId: session.scopeId,
      after: {
        assetId: session.assetId,
        sessionId: session.id,
        reason: terminalMessage,
      },
      now,
    });
    return { session: updatedSession, sourceKey: session.sourceKey };
  });
  await objectStore
    .deleteObject({
      bucketClass: 'private-business',
      key: result.sourceKey,
    })
    .catch(() => undefined);
  return serializeDirectUploadSession(result.session);
}
