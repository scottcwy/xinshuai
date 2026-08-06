import { and, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import { mediaAsset, mediaJob } from '@/config/db/schema';
import { getUuid } from '@/lib/hash';

import { assertKeyBucketClass } from './keys';
import { readVerifiedHlsManifest } from './manifest';
import {
  assertAutomaticRetryAllowed,
  assertMediaAssetTransition,
  assertMediaBucketClass,
  assertMediaJobAttempts,
  assertMediaJobStatus,
  assertMediaJobTransition,
  assertMediaKind,
} from './policy';

type MediaServiceError = Error & { code: string };

function mediaServiceError(code: string, message: string): MediaServiceError {
  const error = new Error(message) as MediaServiceError;
  error.code = code;
  return error;
}

function assertOptionalNonNegativeInteger(
  value: number | null | undefined,
  label: string
) {
  if (
    value !== undefined &&
    value !== null &&
    (!Number.isInteger(value) || value < 0)
  ) {
    throw mediaServiceError('MEDIA_VALUE_INVALID', `${label} 必须是非负整数`);
  }
}

export type CreateProcessingMediaAssetInput = {
  assetId?: string;
  kind: string;
  bucketClass: string;
  title?: string;
  sourceKey: string;
  durationSeconds?: number | null;
  sizeBytes?: number | null;
};

export function validateCreateProcessingMediaAssetInput(
  input: CreateProcessingMediaAssetInput
) {
  assertMediaKind(input.kind);
  assertMediaBucketClass(input.bucketClass);
  if (!input.sourceKey.trim()) {
    throw mediaServiceError(
      'MEDIA_SOURCE_KEY_REQUIRED',
      '媒体源文件 Key 不能为空'
    );
  }
  assertKeyBucketClass(input.sourceKey.trim(), input.bucketClass);
  if (input.assetId !== undefined && !input.assetId.trim()) {
    throw mediaServiceError('MEDIA_ASSET_ID_INVALID', '媒体资产 ID 无效');
  }
  assertOptionalNonNegativeInteger(input.durationSeconds, 'durationSeconds');
  assertOptionalNonNegativeInteger(input.sizeBytes, 'sizeBytes');
}

export async function createProcessingMediaAsset(
  input: CreateProcessingMediaAssetInput
) {
  validateCreateProcessingMediaAssetInput(input);
  const assetId = input.assetId || getUuid();

  return db().transaction(async (tx: any) => {
    const [asset] = await tx
      .insert(mediaAsset)
      .values({
        id: assetId,
        kind: input.kind.trim(),
        bucketClass: input.bucketClass,
        title: input.title?.trim() || '',
        sourceKey: input.sourceKey.trim(),
        manifestKey: null,
        status: 'processing',
        errorCode: null,
        errorMessage: null,
        durationSeconds: input.durationSeconds ?? null,
        sizeBytes: input.sizeBytes ?? null,
        deletedAt: null,
      })
      .returning();
    if (!asset) {
      throw mediaServiceError('MEDIA_CREATE_FAILED', '媒体资产创建失败');
    }

    const [job] = await tx
      .insert(mediaJob)
      .values({
        id: getUuid(),
        assetId,
        kind: input.kind.trim(),
        status: 'pending',
        attempts: 0,
        leaseOwner: null,
        leaseExpiresAt: null,
        errorCode: null,
        errorMessage: null,
        startedAt: null,
        finishedAt: null,
      })
      .returning();
    if (!job) {
      throw mediaServiceError('MEDIA_JOB_CREATE_FAILED', '媒体任务创建失败');
    }
    return { asset, job };
  });
}

export async function transitionMediaAsset(input: {
  assetId: string;
  from: string;
  to: string;
  manifestKey?: string | null;
  durationSeconds?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}) {
  assertMediaAssetTransition(input.from, input.to);
  assertOptionalNonNegativeInteger(input.durationSeconds, 'durationSeconds');

  if (input.to === 'ready') {
    const [asset] = await db()
      .select({
        kind: mediaAsset.kind,
        bucketClass: mediaAsset.bucketClass,
        sourceKey: mediaAsset.sourceKey,
      })
      .from(mediaAsset)
      .where(
        and(
          eq(mediaAsset.id, input.assetId),
          eq(mediaAsset.status, input.from),
          isNull(mediaAsset.deletedAt)
        )
      )
      .limit(1);
    if (!asset) {
      throw mediaServiceError(
        'MEDIA_STATE_CONFLICT',
        '媒体资产状态已变化，请重新读取后重试'
      );
    }
    const isAssignmentVideo =
      asset.kind === 'video' && asset.sourceKey.startsWith('assignment-media/');
    if (asset.kind === 'video' && !isAssignmentVideo) {
      if (asset.bucketClass !== 'private-business') {
        throw mediaServiceError(
          'MEDIA_HLS_OBJECT_MISSING',
          '视频媒体必须保存于私有业务 Bucket'
        );
      }
      if (!input.manifestKey?.trim()) {
        throw mediaServiceError(
          'MEDIA_HLS_MANIFEST_KEY_INVALID',
          '媒体进入 ready 前必须提供 manifest Key'
        );
      }
      await readVerifiedHlsManifest({
        assetId: input.assetId,
        sourceKey: asset.sourceKey,
        manifestKey: input.manifestKey,
      });
    }
  }

  const [updated] = await db()
    .update(mediaAsset)
    .set({
      status: input.to,
      ...(input.manifestKey === undefined
        ? {}
        : { manifestKey: input.manifestKey }),
      ...(input.durationSeconds === undefined
        ? {}
        : { durationSeconds: input.durationSeconds }),
      ...(input.errorCode === undefined ? {} : { errorCode: input.errorCode }),
      ...(input.errorMessage === undefined
        ? {}
        : { errorMessage: input.errorMessage }),
    })
    .where(
      and(
        eq(mediaAsset.id, input.assetId),
        eq(mediaAsset.status, input.from),
        isNull(mediaAsset.deletedAt)
      )
    )
    .returning();
  if (!updated) {
    throw mediaServiceError(
      'MEDIA_STATE_CONFLICT',
      '媒体资产状态已变化，请重新读取后重试'
    );
  }
  return updated;
}

export type MediaJobTransitionInput = {
  jobId?: string;
  from: string;
  to: string;
  attempts?: number;
  leaseOwner?: string | null;
  leaseExpiresAt?: Date | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
};

function assertRunningLease(
  leaseOwner: string | null | undefined,
  leaseExpiresAt: Date | null | undefined
) {
  if (
    !leaseOwner?.trim() ||
    !(leaseExpiresAt instanceof Date) ||
    !Number.isFinite(leaseExpiresAt.getTime()) ||
    leaseExpiresAt.getTime() <= Date.now()
  ) {
    throw mediaServiceError(
      'MEDIA_LEASE_REQUIRED',
      '运行中的媒体任务必须持有未过期租约'
    );
  }
}

export function validateMediaJobTransitionInput(
  input: MediaJobTransitionInput
) {
  assertMediaJobTransition(input.from, input.to);
  assertMediaJobStatus(input.from);
  assertMediaJobStatus(input.to);

  if (input.attempts !== undefined) {
    assertMediaJobAttempts(input.attempts);
  }

  if (input.to === 'running') {
    if (input.attempts === undefined || input.attempts < 1) {
      throw mediaServiceError(
        'MEDIA_ATTEMPTS_INVALID',
        '运行中的媒体任务尝试次数必须从 1 开始'
      );
    }
    assertRunningLease(input.leaseOwner, input.leaseExpiresAt);
  }

  if (input.to === 'pending') {
    if (input.attempts === undefined) {
      throw mediaServiceError(
        'MEDIA_ATTEMPTS_REQUIRED',
        '媒体任务自动重试必须提供尝试次数'
      );
    }
    assertAutomaticRetryAllowed(input.attempts);
  }

  if (input.from === 'running' && input.to !== 'running') {
    if (input.leaseOwner !== null || input.leaseExpiresAt !== null) {
      throw mediaServiceError(
        'MEDIA_LEASE_MUST_CLEAR',
        '媒体任务离开 running 状态时必须清理租约'
      );
    }
  }
}

export async function transitionMediaJob(
  input: MediaJobTransitionInput & { jobId: string }
) {
  validateMediaJobTransitionInput(input);

  const [updated] = await db()
    .update(mediaJob)
    .set({
      status: input.to,
      ...(input.attempts === undefined ? {} : { attempts: input.attempts }),
      ...(input.leaseOwner === undefined
        ? {}
        : { leaseOwner: input.leaseOwner }),
      ...(input.leaseExpiresAt === undefined
        ? {}
        : { leaseExpiresAt: input.leaseExpiresAt }),
      ...(input.errorCode === undefined ? {} : { errorCode: input.errorCode }),
      ...(input.errorMessage === undefined
        ? {}
        : { errorMessage: input.errorMessage }),
      ...(input.startedAt === undefined ? {} : { startedAt: input.startedAt }),
      ...(input.finishedAt === undefined
        ? {}
        : { finishedAt: input.finishedAt }),
    })
    .where(and(eq(mediaJob.id, input.jobId), eq(mediaJob.status, input.from)))
    .returning();
  if (!updated) {
    throw mediaServiceError(
      'MEDIA_STATE_CONFLICT',
      '媒体任务状态已变化，请重新读取后重试'
    );
  }
  return updated;
}
