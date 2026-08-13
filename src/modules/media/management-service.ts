import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  like,
  or,
} from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignmentVersionAttachment,
  brand,
  chapter,
  course,
  courseTeacher,
  lesson,
  mediaAsset,
  mediaJob,
  portfolioCase,
  role,
  siteContentDocument,
  siteContentVersion,
  socialAccount,
  submissionAttachment,
  systemAlert,
  teamMember,
  userRole,
} from '@/config/db/schema';
import {
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import {
  assertKeyBucketClass,
  mediaHlsObjectPrefixForManifest,
  mediaManifestObjectKey,
} from '@/modules/media/keys';
import { readVerifiedHlsManifest } from '@/modules/media/manifest';
import { MEDIA_JOB_CANCELLED } from '@/modules/media/policy';
import {
  deleteR2Object,
  getPublicAssetUrl,
  listR2ObjectKeys,
  type R2BucketClass,
  type R2ObjectStore,
} from '@/modules/media/r2';
import { assertMediaTitle } from '@/modules/media/validation';
import { getUuid } from '@/lib/hash';

import { cleanupExpiredDirectVideoUploads } from './direct-upload';
import type { AdminMediaJobFilters } from './job-list-policy';

type MediaManagementError = Error & { code: string };

function mediaManagementError(
  code: string,
  message: string
): MediaManagementError {
  const error = new Error(message) as MediaManagementError;
  error.code = code;
  return error;
}

function toIso(value: Date | string | null | undefined) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return new Date(value).toISOString();
  return null;
}

function serializeMediaAssetForManagement(asset: any) {
  const publicUrl =
    asset.kind === 'image' && asset.bucketClass === 'public-assets'
      ? getPublicAssetUrl(asset.sourceKey)
      : null;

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

function serializeMediaJobForManagement(job: any) {
  const safeJob = { ...job };
  delete safeJob.leaseOwner;
  return {
    id: safeJob.id,
    assetId: safeJob.assetId,
    kind: safeJob.kind,
    status: safeJob.status,
    attempts: safeJob.attempts,
    leaseExpiresAt: toIso(safeJob.leaseExpiresAt),
    errorCode: safeJob.errorCode,
    errorMessage: safeJob.errorMessage,
    startedAt: toIso(safeJob.startedAt),
    finishedAt: toIso(safeJob.finishedAt),
    createdAt: toIso(safeJob.createdAt),
    updatedAt: toIso(safeJob.updatedAt),
  };
}

const HLS_READINESS_FAILURE_CODES = new Set([
  'MEDIA_HLS_OBJECT_MISSING',
  'MEDIA_HLS_SOURCE_KEY_INVALID',
  'MEDIA_HLS_MANIFEST_KEY_INVALID',
  'MEDIA_MANIFEST_INVALID',
]);

function isManagedReadyVideo(asset: any) {
  if (
    asset.kind !== 'video' ||
    asset.status !== 'ready' ||
    asset.bucketClass !== 'private-business'
  ) {
    return false;
  }
  // Assignment videos are direct-upload originals, not course HLS assets.
  return !(
    typeof asset.sourceKey === 'string' &&
    asset.sourceKey.startsWith('assignment-media/')
  );
}

async function persistReadyVideoFailure(
  asset: any,
  code: string,
  message: string,
  transaction?: any
) {
  const now = new Date();
  const persistFailure = async (tx: any) => {
    const [current] = await tx
      .select()
      .from(mediaAsset)
      .where(and(eq(mediaAsset.id, asset.id), isNull(mediaAsset.deletedAt)))
      .limit(1)
      .for('update');
    if (!current) {
      throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
    }
    if (current.status !== 'ready') return current;
    if (current.manifestKey !== asset.manifestKey) return current;
    const manifestKeyMatches =
      asset.manifestKey === null
        ? isNull(mediaAsset.manifestKey)
        : eq(mediaAsset.manifestKey, asset.manifestKey);

    const [updated] = await tx
      .update(mediaAsset)
      .set({
        status: 'failed',
        manifestKey: null,
        errorCode: code,
        errorMessage: message,
        updatedAt: now,
      })
      .where(
        and(
          eq(mediaAsset.id, asset.id),
          eq(mediaAsset.status, 'ready'),
          manifestKeyMatches,
          isNull(mediaAsset.deletedAt)
        )
      )
      .returning();
    if (!updated) return current;

    const [latestJob] = await tx
      .select()
      .from(mediaJob)
      .where(eq(mediaJob.assetId, asset.id))
      .orderBy(desc(mediaJob.createdAt), desc(mediaJob.id))
      .limit(1);
    if (!latestJob || latestJob.status === 'succeeded') {
      await tx.insert(mediaJob).values({
        id: getUuid(),
        assetId: asset.id,
        kind: latestJob?.kind || 'transcode',
        status: 'failed',
        attempts: latestJob?.attempts || 0,
        leaseOwner: null,
        leaseExpiresAt: null,
        errorCode: code,
        errorMessage: message,
        startedAt: null,
        finishedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }
    return updated;
  };
  return transaction
    ? persistFailure(transaction)
    : db().transaction(persistFailure);
}

export async function reconcileReadyVideoAsset(
  asset: any,
  objectStore?: Pick<R2ObjectStore, 'headObject'> & {
    readObjectText?: (input: {
      bucketClass: 'private-business';
      key: string;
    }) => Promise<string>;
  },
  transaction?: any,
  signal?: AbortSignal
) {
  if (!isManagedReadyVideo(asset)) {
    return asset;
  }

  try {
    await readVerifiedHlsManifest({
      assetId: asset.id,
      sourceKey: asset.sourceKey,
      manifestKey: asset.manifestKey,
      objectStore,
      signal,
    });
    return asset;
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (!HLS_READINESS_FAILURE_CODES.has(code || '')) {
      throw mediaManagementError(
        'MEDIA_STORAGE_UNAVAILABLE',
        '媒体对象暂时无法确认，请稍后重试'
      );
    }
    const message =
      error instanceof Error ? error.message : 'HLS 对象不完整，无法播放';
    return persistReadyVideoFailure(asset, code, message, transaction);
  }
}

export async function reconcileReadyVideoAssetForList(
  asset: any,
  objectStore?: Pick<R2ObjectStore, 'headObject'> & {
    readObjectText?: (input: {
      bucketClass: 'private-business';
      key: string;
    }) => Promise<string>;
  },
  transaction?: any
) {
  if (!isManagedReadyVideo(asset)) {
    return asset;
  }

  try {
    await readVerifiedHlsManifest({
      assetId: asset.id,
      sourceKey: asset.sourceKey,
      manifestKey: asset.manifestKey,
      objectStore,
      verifySegments: false,
    });
    return asset;
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (!HLS_READINESS_FAILURE_CODES.has(code || '')) {
      return asset;
    }
    const message =
      error instanceof Error ? error.message : 'HLS 对象不完整，无法播放';
    return persistReadyVideoFailure(asset, code, message, transaction);
  }
}

// 发布/列表就绪验证提速：30 视频×分片 HEAD 在 8 并发下约 10–20s，
// 120s 发布超时覆盖最坏情况。
export const MEDIA_ASSET_VERIFY_CONCURRENCY = 8;

export async function reconcileReadyVideoAssets(
  assets: any[],
  reconcile: (
    asset: any,
    objectStore?: any,
    transaction?: any,
    signal?: AbortSignal
  ) => Promise<any> = reconcileReadyVideoAsset,
  signal?: AbortSignal
) {
  const reconciled: any[] = [];
  for (
    let offset = 0;
    offset < assets.length;
    offset += MEDIA_ASSET_VERIFY_CONCURRENCY
  ) {
    reconciled.push(
      ...(await Promise.all(
        assets
          .slice(offset, offset + MEDIA_ASSET_VERIFY_CONCURRENCY)
          .map((asset) => reconcile(asset, undefined, undefined, signal))
      ))
    );
  }
  return reconciled;
}

export async function loadVerifiedMediaAssetPage(input: {
  readyOnly: boolean;
  loadPage: () => Promise<{ rows: any[]; total: number }>;
  reconcile?: (asset: any) => Promise<any>;
}) {
  while (true) {
    const page = await input.loadPage();
    const reconciledRows = await reconcileReadyVideoAssets(
      page.rows,
      input.reconcile
    );
    if (!input.readyOnly) return { ...page, rows: reconciledRows };

    const readyRows = reconciledRows.filter(
      (asset: any) => asset.status === 'ready'
    );
    if (readyRows.length === page.rows.length) {
      return { ...page, rows: readyRows };
    }
  }
}

/** Deletes only objects whose keys are owned by the supplied asset. */
type MediaStorageCleanupStore = Pick<R2ObjectStore, 'deleteObject'> & {
  listObjectKeys(input: {
    bucketClass: R2BucketClass;
    prefix: string;
  }): Promise<string[]>;
};

const defaultMediaStorageCleanupStore: MediaStorageCleanupStore = {
  listObjectKeys: ({ bucketClass, prefix }) =>
    listR2ObjectKeys(bucketClass, prefix),
  deleteObject: ({ bucketClass, key }) => deleteR2Object(bucketClass, key),
};

export async function deleteMediaAssetStorage(
  asset: {
    id: string;
    kind: string;
    bucketClass: string;
    sourceKey: string;
    manifestKey: string | null;
  },
  inputStore: MediaStorageCleanupStore = defaultMediaStorageCleanupStore
) {
  const hlsPrefix = mediaManifestObjectKey(asset.id).replace(
    /index\.m3u8$/,
    ''
  );
  const belongsToAsset = (key: string) => {
    try {
      assertKeyBucketClass(key, asset.bucketClass);
    } catch {
      return false;
    }
    const segments = key.split('/');
    if (segments[0] === 'media') {
      return (
        (segments[1] === 'source' || segments[1] === 'hls') &&
        segments[2] === asset.id
      );
    }
    if (
      segments[0] === 'attachments' ||
      segments[0] === 'assignment-media' ||
      segments[0] === 'site'
    ) {
      return segments[2] === asset.id;
    }
    return false;
  };
  const knownKeys = [asset.sourceKey, asset.manifestKey].filter(
    (key): key is string =>
      typeof key === 'string' && key.length > 0 && belongsToAsset(key)
  );
  let hlsKeys: string[] = [];
  let listError: unknown = null;
  if (asset.kind === 'video' && asset.bucketClass === 'private-business') {
    try {
      hlsKeys = (
        await inputStore.listObjectKeys({
          bucketClass: 'private-business',
          prefix: hlsPrefix,
        })
      ).filter(belongsToAsset);
    } catch (error) {
      listError = error;
    }
  }
  const keys = [...new Set([...knownKeys, ...hlsKeys])];
  await Promise.all(
    keys.map((key) =>
      inputStore.deleteObject({
        bucketClass: asset.bucketClass as R2BucketClass,
        key,
      })
    )
  );
  if (listError) throw listError;
}

/** Retries cleanup for soft-deleted assets after a synchronous DELETE failure. */
export async function cleanupDeletedMediaAssets(input: {
  now?: Date;
  onError?: (error: unknown) => void;
}) {
  const now = input.now || new Date();
  const errors: unknown[] = [];
  const assets = await db()
    .select()
    .from(mediaAsset)
    .where(isNotNull(mediaAsset.deletedAt))
    .orderBy(asc(mediaAsset.updatedAt), asc(mediaAsset.id))
    .limit(500);
  const report = (error: unknown) => {
    errors.push(error);
    input.onError?.(error);
  };
  const directCleanup = await cleanupExpiredDirectVideoUploads({
    scopeType: 'admin-media',
    now,
    objectStore: defaultMediaStorageCleanupStore,
    onError: report,
    audit: ({ tx, actorId, action, resourceId, after, now: auditNow }) =>
      writeAuditLogInTransaction(tx, {
        actorId,
        action,
        resourceType: 'media_asset',
        resourceId,
        before: null,
        after,
        createdAt: auditNow,
      }),
  });
  const directlyDeletedAssetIds = new Set(directCleanup.deletedAssetIds);

  for (const asset of assets) {
    if (directlyDeletedAssetIds.has(asset.id)) continue;
    try {
      await deleteMediaAssetStorage(asset);
      await db()
        .update(mediaAsset)
        .set({ manifestKey: null, updatedAt: now })
        .where(eq(mediaAsset.id, asset.id));
    } catch (error) {
      report(error);
    }
  }
  return { errors };
}

function activeRoleCondition(now: Date) {
  return or(isNull(userRole.expiresAt), gt(userRole.expiresAt, now));
}

async function hasAdminRole(tx: any, userId: string, now: Date) {
  const [assignment] = await tx
    .select({ id: userRole.id })
    .from(userRole)
    .innerJoin(role, eq(role.id, userRole.roleId))
    .where(
      and(
        eq(userRole.userId, userId),
        eq(role.name, 'admin'),
        eq(role.status, 'active'),
        activeRoleCondition(now)
      )
    )
    .limit(1);
  return Boolean(assignment);
}

async function getTeacherReferencedAssetIds(tx: any, userId: string) {
  const [lessonRows, courseRows] = await Promise.all([
    tx
      .select({ assetId: lesson.videoAssetId })
      .from(lesson)
      .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
      .innerJoin(courseTeacher, eq(courseTeacher.courseId, chapter.courseId))
      .where(
        and(
          eq(courseTeacher.teacherUserId, userId),
          isNotNull(lesson.videoAssetId),
          isNull(lesson.deletedAt),
          isNull(chapter.deletedAt)
        )
      ),
    tx
      .select({ assetId: course.coverAssetId })
      .from(course)
      .innerJoin(courseTeacher, eq(courseTeacher.courseId, course.id))
      .where(
        and(
          eq(courseTeacher.teacherUserId, userId),
          isNotNull(course.coverAssetId),
          isNull(course.deletedAt)
        )
      ),
  ]);

  return [
    ...new Set(
      [...lessonRows, ...courseRows]
        .map((row: { assetId: string | null }) => row.assetId)
        .filter((assetId): assetId is string => Boolean(assetId))
    ),
  ];
}

export async function canReadMediaAsset(
  tx: any,
  userId: string,
  asset: any,
  now: Date,
  admin?: boolean
) {
  if (admin ?? (await hasAdminRole(tx, userId, now))) return true;
  if (asset.createdBy === userId) return true;
  const referencedIds = await getTeacherReferencedAssetIds(tx, userId);
  return referencedIds.includes(asset.id);
}

async function getMediaAssetOrThrow(tx: any, assetId: string, lock = false) {
  let query = tx
    .select()
    .from(mediaAsset)
    .where(
      and(
        eq(mediaAsset.id, assetId),
        inArray(mediaAsset.kind, ['image', 'video']),
        isNull(mediaAsset.deletedAt)
      )
    )
    .limit(1);
  if (lock) query = query.for('update');
  const [asset] = await query;
  if (!asset) throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
  return asset;
}

function visibleAssetCondition(
  userId: string,
  isAdmin: boolean,
  referencedIds: string[]
) {
  if (isAdmin) return undefined;
  return referencedIds.length
    ? or(
        eq(mediaAsset.createdBy, userId),
        inArray(mediaAsset.id, referencedIds)
      )
    : eq(mediaAsset.createdBy, userId);
}

export async function listAdminMediaAssets(input: {
  userId: string;
  page: number;
  pageSize: number;
  kind?: 'image' | 'video';
  status?: 'processing' | 'ready' | 'failed';
  createdBy?: string;
}) {
  const visibility = await db().transaction(async (tx: any) => {
    const now = new Date();
    const isAdmin = await hasAdminRole(tx, input.userId, now);
    return {
      isAdmin,
      referencedIds: isAdmin
        ? []
        : await getTeacherReferencedAssetIds(tx, input.userId),
    };
  });
  const conditions = () => {
    const values = [
      isNull(mediaAsset.deletedAt),
      inArray(mediaAsset.kind, ['image', 'video']),
    ];
    const visible = visibleAssetCondition(
      input.userId,
      visibility.isAdmin,
      visibility.referencedIds
    );
    if (visible) values.push(visible);
    if (input.kind) values.push(eq(mediaAsset.kind, input.kind));
    if (input.status) values.push(eq(mediaAsset.status, input.status));
    if (input.createdBy) {
      values.push(eq(mediaAsset.createdBy, input.createdBy));
    }
    return values;
  };

  const result = await loadVerifiedMediaAssetPage({
    readyOnly: input.status === 'ready',
    reconcile: reconcileReadyVideoAssetForList,
    loadPage: () =>
      db().transaction(async (tx: any) => {
        const where = and(...conditions());
        const [totalResult] = await tx
          .select({ count: count() })
          .from(mediaAsset)
          .where(where);
        const rows = await tx
          .select()
          .from(mediaAsset)
          .where(where)
          .orderBy(desc(mediaAsset.createdAt), desc(mediaAsset.id))
          .limit(input.pageSize)
          .offset((input.page - 1) * input.pageSize);
        return { rows, total: Number(totalResult?.count || 0) };
      }),
  });
  return {
    items: result.rows.map(serializeMediaAssetForManagement),
    total: result.total,
  };
}

export async function getAdminMediaAsset(userId: string, assetId: string) {
  return db().transaction(async (tx: any) => {
    const asset = await getMediaAssetOrThrow(tx, assetId, true);
    if (!(await canReadMediaAsset(tx, userId, asset, new Date()))) {
      throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
    }
    return serializeMediaAssetForManagement(
      await reconcileReadyVideoAssetForList(asset, undefined, tx)
    );
  });
}

export async function updateMediaAssetTitle(input: {
  userId: string;
  assetId: string;
  title: unknown;
  auditContext?: AuditContext;
}) {
  const title = assertMediaTitle(input.title);
  return db().transaction(async (tx: any) => {
    const asset = await getMediaAssetOrThrow(tx, input.assetId, true);
    const isAdmin = await hasAdminRole(tx, input.userId, new Date());
    if (isAdmin !== true && asset.createdBy !== input.userId) {
      throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
    }
    if (asset.title === title) return serializeMediaAssetForManagement(asset);

    const now = new Date();
    const [updated] = await tx
      .update(mediaAsset)
      .set({ title, updatedAt: now })
      .where(eq(mediaAsset.id, input.assetId))
      .returning();
    if (!updated) {
      throw mediaManagementError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');
    }
    await writeAuditLogInTransaction(tx, {
      actorId: input.userId,
      action: 'media.asset_title_updated',
      resourceType: 'media_asset',
      resourceId: input.assetId,
      before: { title: asset.title },
      after: { title },
      auditContext: input.auditContext,
      createdAt: now,
    });
    return serializeMediaAssetForManagement(updated);
  });
}

/**
 * 取消处理中媒体任务（media-task-cancel-v1 §2.1）的事务核心：调用方必须已锁定
 * 资产并完成权限校验。置 `mediaJob`（pending/running）为终态
 * `failed + MEDIA_JOB_CANCELLED` 并清租约（不进入自动重试），置 `mediaAsset` 为
 * `failed + MEDIA_JOB_CANCELLED` 并清 manifestKey，写审计 `media.video.cancel_processing`。
 * 幂等：已 `failed + MEDIA_JOB_CANCELLED` 时返回 cancelled=false（重复取消成功）。
 */
export async function cancelProcessingMediaAssetInTransaction(
  tx: any,
  input: {
    asset: any;
    actorId: string;
    reason?: string;
    auditContext?: AuditContext;
    now?: Date;
  }
): Promise<{ asset: any }> {
  const now = input.now || new Date();
  const reason = input.reason?.trim()
    ? input.reason.trim().slice(0, 2000)
    : null;
  if (
    input.asset.status === 'failed' &&
    input.asset.errorCode === MEDIA_JOB_CANCELLED
  ) {
    // 幂等：不再写审计，但仍返回资产供调用方执行对象清理补偿。
    return { asset: input.asset };
  }
  if (input.asset.status !== 'processing') {
    throw mediaManagementError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');
  }
  await tx
    .update(mediaJob)
    .set({
      status: 'failed',
      leaseOwner: null,
      leaseExpiresAt: null,
      nextAttemptAt: null,
      errorCode: MEDIA_JOB_CANCELLED,
      errorMessage: reason,
      finishedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(mediaJob.assetId, input.asset.id),
        inArray(mediaJob.status, ['pending', 'running'])
      )
    );
  const [updated] = await tx
    .update(mediaAsset)
    .set({
      status: 'failed',
      manifestKey: null,
      errorCode: MEDIA_JOB_CANCELLED,
      errorMessage: reason,
      updatedAt: now,
    })
    .where(
      and(
        eq(mediaAsset.id, input.asset.id),
        eq(mediaAsset.status, 'processing'),
        isNull(mediaAsset.deletedAt)
      )
    )
    .returning();
  if (!updated) {
    throw mediaManagementError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');
  }
  await writeAuditLogInTransaction(tx, {
    actorId: input.actorId,
    action: 'media.video.cancel_processing',
    resourceType: 'media_asset',
    resourceId: input.asset.id,
    before: {
      status: input.asset.status,
      errorCode: input.asset.errorCode,
      errorMessage: input.asset.errorMessage,
      manifestKey: input.asset.manifestKey,
    },
    after: {
      status: 'failed',
      errorCode: MEDIA_JOB_CANCELLED,
      errorMessage: reason,
      manifestKey: null,
    },
    auditContext: input.auditContext,
    createdAt: now,
  });
  return { asset: updated };
}

/** 取消后对象清理失败的 systemAlert 补偿（与删除资产同语义）。 */
export async function reportMediaStorageCleanupFailure(
  assetId: string,
  error: unknown
) {
  const detail =
    error instanceof Error ? error.message : '媒体对象存储清理失败';
  await db()
    .insert(systemAlert)
    .values({
      id: getUuid(),
      type: 'media_failure',
      severity: 'critical',
      status: 'open',
      message: `媒体资产 ${assetId} 取消后对象清理失败：${detail}`,
      detectedAt: new Date(),
      resolvedBy: null,
      resolvedAt: null,
    });
}

/** 管理端取消处理中任务：`POST /api/admin/media-assets/{assetId}/cancel-processing`。 */
export async function cancelMediaAssetProcessing(
  input: {
    userId: string;
    assetId: string;
    reason?: string;
    auditContext?: AuditContext;
  },
  cleanupStore: MediaStorageCleanupStore = defaultMediaStorageCleanupStore
) {
  const { asset } = await db().transaction(async (tx: any) => {
    const [asset] = await tx
      .select()
      .from(mediaAsset)
      .where(
        and(
          eq(mediaAsset.id, input.assetId),
          inArray(mediaAsset.kind, ['image', 'video']),
          isNull(mediaAsset.deletedAt)
        )
      )
      .limit(1)
      .for('update');
    if (!asset) throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
    const isAdmin = await hasAdminRole(tx, input.userId, new Date());
    if (isAdmin !== true && asset.createdBy !== input.userId) {
      throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
    }
    return cancelProcessingMediaAssetInTransaction(tx, {
      asset,
      actorId: input.userId,
      reason: input.reason,
      auditContext: input.auditContext,
    });
  });
  // 幂等重复取消同样执行对象清理：删除本身幂等，首次清理失败后重试可补偿，
  // 避免取消资产（deletedAt 为 null）的源对象/HLS 永久残留。
  try {
    await deleteMediaAssetStorage(asset, cleanupStore);
  } catch (error) {
    await reportMediaStorageCleanupFailure(asset.id, error);
    throw mediaManagementError(
      'MEDIA_STORAGE_CLEANUP_FAILED',
      '媒体对象清理失败，请重试取消'
    );
  }
  return serializeMediaAssetForManagement(asset);
}

async function findMediaReference(tx: any, assetId: string) {
  const checks = await Promise.all([
    tx
      .select({ id: lesson.id })
      .from(lesson)
      .where(eq(lesson.videoAssetId, assetId))
      .limit(1),
    tx
      .select({ id: course.id })
      .from(course)
      .where(eq(course.coverAssetId, assetId))
      .limit(1),
    tx
      .select({ id: portfolioCase.id })
      .from(portfolioCase)
      .where(
        or(
          eq(portfolioCase.coverImageAssetId, assetId),
          eq(portfolioCase.videoAssetId, assetId)
        )
      )
      .limit(1),
    tx
      .select({ id: teamMember.id })
      .from(teamMember)
      .where(eq(teamMember.portraitImageAssetId, assetId))
      .limit(1),
    tx
      .select({ id: brand.id })
      .from(brand)
      .where(eq(brand.logoImageAssetId, assetId))
      .limit(1),
    tx
      .select({ id: socialAccount.id })
      .from(socialAccount)
      .where(eq(socialAccount.logoImageAssetId, assetId))
      .limit(1),
    tx
      .select({ id: submissionAttachment.id })
      .from(submissionAttachment)
      .where(eq(submissionAttachment.assetId, assetId))
      .limit(1),
    tx
      .select({ id: assignmentVersionAttachment.id })
      .from(assignmentVersionAttachment)
      .where(eq(assignmentVersionAttachment.assetId, assetId))
      .limit(1),
    tx
      .select({ id: siteContentDocument.id })
      .from(siteContentDocument)
      .where(like(siteContentDocument.draftJson, `%${assetId}%`))
      .limit(1),
    tx
      .select({ id: siteContentVersion.id })
      .from(siteContentVersion)
      .where(like(siteContentVersion.contentJson, `%${assetId}%`))
      .limit(1),
  ]);
  return checks.some((rows: unknown[]) => rows.length > 0);
}

async function getActiveMediaJob(tx: any, assetId: string, lock = false) {
  let query = tx
    .select()
    .from(mediaJob)
    .where(
      and(
        eq(mediaJob.assetId, assetId),
        inArray(mediaJob.status, ['pending', 'running'])
      )
    )
    .orderBy(asc(mediaJob.createdAt), asc(mediaJob.id))
    .limit(1);
  if (lock) query = query.for('update');
  const [job] = await query;
  return job || null;
}

export async function deleteMediaAsset(
  input: {
    userId: string;
    assetId: string;
    auditContext?: AuditContext;
  },
  cleanupStore: MediaStorageCleanupStore = defaultMediaStorageCleanupStore
) {
  const deleted = await db().transaction(async (tx: any) => {
    const [asset] = await tx
      .select()
      .from(mediaAsset)
      .where(
        and(
          eq(mediaAsset.id, input.assetId),
          inArray(mediaAsset.kind, ['image', 'video'])
        )
      )
      .limit(1)
      .for('update');
    if (!asset) throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
    const isAdmin = await hasAdminRole(tx, input.userId, new Date());
    if (isAdmin !== true && asset.createdBy !== input.userId) {
      throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
    }
    if (asset.deletedAt) return asset;

    if (
      asset.status === 'processing' ||
      (await getActiveMediaJob(tx, asset.id, true))
    ) {
      throw mediaManagementError('MEDIA_ASSET_BUSY', '媒体资产正在处理中');
    }
    if (await findMediaReference(tx, asset.id)) {
      throw mediaManagementError('RESOURCE_IN_USE', '媒体资产仍被业务对象引用');
    }

    const now = new Date();
    const [deleted] = await tx
      .update(mediaAsset)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(mediaAsset.id, asset.id), isNull(mediaAsset.deletedAt)))
      .returning();
    if (!deleted) {
      throw mediaManagementError('MEDIA_STATE_CONFLICT', '媒体资产状态已变化');
    }
    await writeAuditLogInTransaction(tx, {
      actorId: input.userId,
      action: 'media.asset_deleted',
      resourceType: 'media_asset',
      resourceId: asset.id,
      before: { kind: asset.kind, status: asset.status },
      after: { deletedAt: now.toISOString() },
      auditContext: input.auditContext,
      createdAt: now,
    });
    return deleted;
  });

  try {
    await deleteMediaAssetStorage(deleted, cleanupStore);
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : '媒体对象存储清理失败';
    await db()
      .insert(systemAlert)
      .values({
        id: getUuid(),
        type: 'media_failure',
        severity: 'critical',
        status: 'open',
        message: `媒体资产 ${deleted.id} 对象清理失败：${detail}`,
        detectedAt: new Date(),
        resolvedBy: null,
        resolvedAt: null,
      });
    throw mediaManagementError(
      'MEDIA_STORAGE_CLEANUP_FAILED',
      '媒体对象清理失败，请重试删除'
    );
  }
  return serializeMediaAssetForManagement(deleted);
}

async function getJobWithAsset(tx: any, jobId: string, lock = false) {
  let query = tx
    .select({ job: mediaJob, asset: mediaAsset })
    .from(mediaJob)
    .innerJoin(mediaAsset, eq(mediaAsset.id, mediaJob.assetId))
    .where(
      and(
        eq(mediaJob.id, jobId),
        inArray(mediaAsset.kind, ['image', 'video']),
        isNull(mediaAsset.deletedAt)
      )
    )
    .limit(1);
  if (lock) query = query.for('update', { of: mediaJob });
  const [result] = await query;
  if (!result) throw mediaManagementError('NOT_FOUND', '媒体任务不存在');
  return result;
}

export async function getAdminMediaJob(userId: string, jobId: string) {
  return db().transaction(async (tx: any) => {
    const result = await getJobWithAsset(tx, jobId);
    if (!(await canReadMediaAsset(tx, userId, result.asset, new Date()))) {
      throw mediaManagementError('NOT_FOUND', '媒体任务不存在');
    }
    return serializeMediaJobForManagement(result.job);
  });
}

export async function listAdminMediaJobs(
  input: {
    userId: string;
    page: number;
    pageSize: number;
  } & AdminMediaJobFilters
) {
  return db().transaction(async (tx: any) => {
    const now = new Date();
    const isAdmin = await hasAdminRole(tx, input.userId, now);
    const referencedIds = isAdmin
      ? []
      : await getTeacherReferencedAssetIds(tx, input.userId);
    const conditions = [
      inArray(mediaAsset.kind, ['image', 'video']),
      isNull(mediaAsset.deletedAt),
    ];
    const visible = visibleAssetCondition(input.userId, isAdmin, referencedIds);
    if (visible) conditions.push(visible);
    if (input.status) conditions.push(eq(mediaJob.status, input.status));
    if (input.kind) conditions.push(eq(mediaJob.kind, input.kind));
    if (input.assetId) conditions.push(eq(mediaJob.assetId, input.assetId));
    const where = and(...conditions);

    const [totalResult] = await tx
      .select({ count: count() })
      .from(mediaJob)
      .innerJoin(mediaAsset, eq(mediaAsset.id, mediaJob.assetId))
      .where(where);
    const rows = await tx
      .select({ job: mediaJob })
      .from(mediaJob)
      .innerJoin(mediaAsset, eq(mediaAsset.id, mediaJob.assetId))
      .where(where)
      .orderBy(desc(mediaJob.createdAt), asc(mediaJob.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);

    return {
      items: rows.map((row: { job: any }) =>
        serializeMediaJobForManagement(row.job)
      ),
      total: Number(totalResult?.count || 0),
    };
  });
}

export async function retryMediaJob(input: {
  userId: string;
  jobId: string;
  auditContext?: AuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const result = await getJobWithAsset(tx, input.jobId);
    const [lockedAsset] = await tx
      .select()
      .from(mediaAsset)
      .where(
        and(eq(mediaAsset.id, result.asset.id), isNull(mediaAsset.deletedAt))
      )
      .limit(1)
      .for('update');
    if (!lockedAsset) {
      throw mediaManagementError('NOT_FOUND', '媒体资产不存在');
    }
    const now = new Date();
    const isAdmin = await hasAdminRole(tx, input.userId, now);
    if (
      !(await canReadMediaAsset(tx, input.userId, lockedAsset, now, isAdmin))
    ) {
      throw mediaManagementError('NOT_FOUND', '媒体任务不存在');
    }
    if (!isAdmin && lockedAsset.createdBy !== input.userId) {
      throw mediaManagementError('NOT_FOUND', '媒体任务不存在');
    }

    const activeJob = await getActiveMediaJob(tx, lockedAsset.id, true);
    if (activeJob) {
      return {
        job: serializeMediaJobForManagement(activeJob),
        status: 200,
      };
    }
    if (result.job.status !== 'failed' || lockedAsset.status !== 'failed') {
      throw mediaManagementError(
        'MEDIA_JOB_STATE_CONFLICT',
        '媒体任务当前状态不允许重试'
      );
    }

    const [processingAsset] = await tx
      .update(mediaAsset)
      .set({
        status: 'processing',
        manifestKey: null,
        errorCode: null,
        errorMessage: null,
        updatedAt: now,
      })
      .where(
        and(eq(mediaAsset.id, lockedAsset.id), eq(mediaAsset.status, 'failed'))
      )
      .returning({ id: mediaAsset.id });
    if (!processingAsset) {
      throw mediaManagementError(
        'MEDIA_JOB_STATE_CONFLICT',
        '媒体任务当前状态不允许重试'
      );
    }
    const [replacement] = await tx
      .insert(mediaJob)
      .values({
        id: getUuid(),
        assetId: lockedAsset.id,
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
    if (!replacement) {
      throw mediaManagementError('MEDIA_JOB_CREATE_FAILED', '媒体任务创建失败');
    }
    await writeAuditLogInTransaction(tx, {
      actorId: input.userId,
      action: 'media.job_retried',
      resourceType: 'media_job',
      resourceId: input.jobId,
      before: { status: result.job.status, assetId: lockedAsset.id },
      after: { replacementJobId: replacement.id, status: replacement.status },
      auditContext: input.auditContext,
      createdAt: now,
    });
    return {
      job: serializeMediaJobForManagement(replacement),
      status: 202,
    };
  });
}
