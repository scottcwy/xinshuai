import { desc } from 'drizzle-orm';

import { db } from '@/core/db';
import { storageCapacitySnapshot } from '@/config/db/schema';
import { createSystemAlert } from '@/modules/alerts/service';
import { getUuid } from '@/lib/hash';

import { CAPACITY_LIMITS, evaluateBucketCapacity } from './capacity';
import { createR2ListClient, type R2BucketClass } from './r2';
import { paginateAllKeys } from './r2-list';

export const STORAGE_CAPACITY_STALE_AFTER_MS = 60 * 60 * 1000;

type CapacityServiceError = Error & { code: string };

function capacityServiceError(code: string, message: string) {
  const error = new Error(message) as CapacityServiceError;
  error.code = code;
  return error;
}

type CapacityBucket =
  | 'publicAssetsBytes'
  | 'courseMediaBytes'
  | 'attachmentsBytes'
  | 'backupsBytes';

type ListCapacityObjects = (
  bucketClass: R2BucketClass,
  prefix: string
) => Promise<{ totalBytes: number }>;

async function listR2Prefix(bucketClass: R2BucketClass, prefix: string) {
  const client = await createR2ListClient(bucketClass);
  return paginateAllKeys({
    fetch: client.fetch,
    endpoint: client.endpoint,
    bucket: client.bucket,
    prefix,
    maxIterations: 1_000,
  });
}

const defaultListCapacityObjects: ListCapacityObjects = async (
  bucketClass,
  prefix
) => listR2Prefix(bucketClass, prefix);

function assertSafeBytes(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw capacityServiceError('STORAGE_CAPACITY_UNAVAILABLE', `${label} 无效`);
  }
  return value;
}

function snapshotData(snapshot: any, now = new Date()) {
  const publicAssetsBytes = assertSafeBytes(
    Number(snapshot.publicAssetsBytes),
    'publicAssetsBytes'
  );
  const courseMediaBytes = assertSafeBytes(
    Number(snapshot.courseMediaBytes),
    'courseMediaBytes'
  );
  const attachmentsBytes = assertSafeBytes(
    Number(snapshot.attachmentsBytes),
    'attachmentsBytes'
  );
  const backupsBytes = assertSafeBytes(
    Number(snapshot.backupsBytes),
    'backupsBytes'
  );
  const totalBytes = assertSafeBytes(Number(snapshot.totalBytes), 'totalBytes');
  const collectedAt =
    snapshot.collectedAt instanceof Date
      ? snapshot.collectedAt
      : new Date(snapshot.collectedAt);
  if (Number.isNaN(collectedAt.getTime())) {
    throw capacityServiceError(
      'STORAGE_CAPACITY_UNAVAILABLE',
      '容量快照时间无效'
    );
  }
  const evaluation = evaluateBucketCapacity({
    publicAssetsBytes,
    privateBusinessBytes: courseMediaBytes + attachmentsBytes,
    backupBytes: backupsBytes,
  });
  return {
    publicAssetsBytes,
    courseMediaBytes,
    attachmentsBytes,
    backupsBytes,
    totalBytes,
    budgetBytes: CAPACITY_LIMITS.totalBudgetBytes,
    warningThresholdBytes:
      CAPACITY_LIMITS.totalBudgetBytes * CAPACITY_LIMITS.warningRatio,
    videoBlockThresholdBytes:
      CAPACITY_LIMITS.totalBudgetBytes * CAPACITY_LIMITS.videoUploadBlockRatio,
    videoUploadsBlocked: evaluation.blockVideoUploads,
    collectedAt: collectedAt.toISOString(),
    stale:
      now.getTime() - collectedAt.getTime() > STORAGE_CAPACITY_STALE_AFTER_MS,
  };
}

export async function collectStorageCapacitySnapshot(input?: {
  now?: Date;
  listCapacityObjects?: ListCapacityObjects;
}) {
  const now = input?.now || new Date();
  const listCapacityObjects =
    input?.listCapacityObjects || defaultListCapacityObjects;
  try {
    const [publicAssets, courseMedia, attachments, backups] = await Promise.all(
      [
        listCapacityObjects('public-assets', ''),
        listCapacityObjects('private-business', 'media/'),
        listCapacityObjects('private-business', 'attachments/'),
        listCapacityObjects('backup', 'postgres/'),
      ]
    );
    const publicAssetsBytes = assertSafeBytes(
      publicAssets.totalBytes,
      'publicAssetsBytes'
    );
    const courseMediaBytes = assertSafeBytes(
      courseMedia.totalBytes,
      'courseMediaBytes'
    );
    const attachmentsBytes = assertSafeBytes(
      attachments.totalBytes,
      'attachmentsBytes'
    );
    const backupsBytes = assertSafeBytes(backups.totalBytes, 'backupsBytes');
    const totalBytes = assertSafeBytes(
      publicAssetsBytes + courseMediaBytes + attachmentsBytes + backupsBytes,
      'totalBytes'
    );
    const [snapshot] = await db()
      .insert(storageCapacitySnapshot)
      .values({
        id: getUuid(),
        publicAssetsBytes,
        courseMediaBytes,
        attachmentsBytes,
        backupsBytes,
        totalBytes,
        collectedAt: now,
      })
      .returning();
    if (!snapshot) {
      throw capacityServiceError(
        'STORAGE_CAPACITY_UNAVAILABLE',
        '容量快照写入失败'
      );
    }
    return snapshotData(snapshot, now);
  } catch (error) {
    await createSystemAlert({
      type: 'capacity_threshold',
      severity: 'critical',
      message: 'R2 容量采集失败，保留上一份快照',
      detectedAt: now,
    }).catch(() => undefined);
    if ((error as { code?: string })?.code === 'STORAGE_CAPACITY_UNAVAILABLE') {
      throw error;
    }
    throw capacityServiceError(
      'STORAGE_CAPACITY_UNAVAILABLE',
      'R2 容量采集暂不可用'
    );
  }
}

export async function getLatestStorageCapacity(now = new Date()) {
  const [snapshot] = await db()
    .select()
    .from(storageCapacitySnapshot)
    .orderBy(
      desc(storageCapacitySnapshot.collectedAt),
      desc(storageCapacitySnapshot.id)
    )
    .limit(1);
  if (!snapshot) {
    throw capacityServiceError('STORAGE_CAPACITY_UNAVAILABLE', '暂无容量快照');
  }
  return snapshotData(snapshot, now);
}

export async function assertVideoUploadCapacity(now = new Date()) {
  const latest = await getLatestStorageCapacity(now);
  if (latest.stale || latest.videoUploadsBlocked) {
    throw capacityServiceError(
      'STORAGE_CAPACITY_UNAVAILABLE',
      '视频上传因容量快照过期或达到阈值而暂不可用'
    );
  }
}

export type { CapacityBucket, ListCapacityObjects };
