import { and, count, eq, gt, gte, inArray, lte, sql } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import { mediaAsset, mediaUploadRequest } from '@/config/db/schema';
import { getUuid } from '@/lib/hash';

import {
  assertMediaUploadKind,
  assertMediaUploadRequestStatus,
  getMediaUploadSlotGroup,
  MEDIA_UPLOAD_IDEMPOTENCY_TTL_MS,
  MEDIA_UPLOAD_KINDS,
  MEDIA_UPLOAD_LEASE_TTL_MS,
  MEDIA_UPLOAD_REQUEST_STATUSES,
  MEDIA_UPLOAD_SLOT_LIMITS,
  type MediaUploadKind,
  type MediaUploadRequestStatus,
} from './policy';

type UploadRequestError = Error & { code: string };

function uploadRequestError(code: string, message: string): UploadRequestError {
  const error = new Error(message) as UploadRequestError;
  error.code = code;
  return error;
}

function assertText(value: string, field: string, maxLength = 255) {
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw uploadRequestError('MEDIA_UPLOAD_REQUEST_INVALID', `${field} 无效`);
  }
  return normalized;
}

function assertHash(value: string) {
  const normalized = assertText(value, 'requestHash', 128);
  if (!/^[a-f0-9]+$/i.test(normalized)) {
    throw uploadRequestError(
      'MEDIA_UPLOAD_REQUEST_INVALID',
      'requestHash 无效'
    );
  }
  return normalized.toLowerCase();
}

function isPostgres() {
  return ['postgres', 'postgresql'].includes(
    envConfigs.database_provider.toLowerCase()
  );
}

async function lockPostgresAdvisory(tx: any, key: string) {
  if (!isPostgres()) return;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
}

function parseResponseJson(value: string | null) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function slotCountForKind(kinds: string[], kind: MediaUploadKind) {
  const group = getMediaUploadSlotGroup(kind);
  return kinds.reduce(
    (count, value) =>
      getMediaUploadSlotGroup(value as MediaUploadKind) === group
        ? count + 1
        : count,
    0
  );
}

export type ClaimMediaUploadRequestInput = {
  actorId: string;
  endpointScope: string;
  idempotencyKey: string;
  requestHash: string;
  kind: MediaUploadKind;
  sizeBytes?: number;
  now?: Date;
  preflight?: boolean;
};

export type ClaimedMediaUploadRequest = {
  state: 'claimed';
  requestId: string;
  leaseExpiresAt: Date;
  expiresAt: Date;
};

export type VerifyMediaUploadRequest = {
  state: 'verify';
  requestId: string;
  expiresAt: Date;
};

export type ReplayMediaUploadRequest = {
  state: 'replay';
  requestId: string;
  responseStatus: number;
  response: unknown;
};

async function assertAttachmentRateLimit(tx: any, actorId: string, now: Date) {
  await lockPostgresAdvisory(tx, `media-upload-rate:${actorId}`);
  const since = new Date(now.getTime() - 60 * 60 * 1000);
  const [recent] = await tx
    .select({ count: count() })
    .from(mediaUploadRequest)
    .where(
      and(
        eq(mediaUploadRequest.actorId, actorId),
        eq(mediaUploadRequest.endpointScope, 'me-attachments'),
        gte(mediaUploadRequest.createdAt, since)
      )
    );
  if (Number(recent?.count || 0) >= 20) {
    throw uploadRequestError('ATTACHMENT_RATE_LIMITED', '附件上传频率超出限制');
  }
}

async function assertUserImageRateLimit(tx: any, actorId: string, now: Date) {
  await lockPostgresAdvisory(tx, `media-upload-rate:${actorId}`);
  const since = new Date(now.getTime() - 60 * 60 * 1000);
  const [recent] = await tx
    .select({ count: count() })
    .from(mediaUploadRequest)
    .where(
      and(
        eq(mediaUploadRequest.actorId, actorId),
        eq(mediaUploadRequest.endpointScope, 'me-images'),
        gte(mediaUploadRequest.createdAt, since)
      )
    );
  if (Number(recent?.count || 0) >= 20) {
    throw uploadRequestError('IMAGE_RATE_LIMITED', '图片上传频率超出限制');
  }
}

export async function assertAttachmentPendingLimit(
  tx: any,
  actorId: string,
  sizeBytes: number,
  now: Date
) {
  await lockPostgresAdvisory(tx, `media-upload-pending:${actorId}`);
  const [pending] = await tx
    .select({
      count: count(),
      totalBytes:
        sql<number>`coalesce(sum(${mediaAsset.sizeBytes}), 0)`.mapWith(Number),
    })
    .from(mediaAsset)
    .where(
      and(
        eq(mediaAsset.ownerUserId, actorId),
        eq(mediaAsset.kind, 'attachment'),
        eq(mediaAsset.status, 'ready'),
        gt(mediaAsset.pendingExpiresAt, now),
        sql`${mediaAsset.deletedAt} is null`
      )
    );
  if (
    Number(pending?.count || 0) + 1 > 10 ||
    Number(pending?.totalBytes || 0) + sizeBytes > 500 * 1024 * 1024
  ) {
    throw uploadRequestError(
      'ATTACHMENT_PENDING_LIMIT',
      '未绑定附件已达到数量或容量上限'
    );
  }
}

export async function claimMediaUploadRequest(
  input: ClaimMediaUploadRequestInput
): Promise<
  | ClaimedMediaUploadRequest
  | VerifyMediaUploadRequest
  | ReplayMediaUploadRequest
> {
  const actorId = assertText(input.actorId, 'actorId', 128);
  const endpointScope = assertText(input.endpointScope, 'endpointScope', 128);
  const idempotencyKey = assertText(input.idempotencyKey, 'Idempotency-Key');
  const requestHash = assertHash(input.requestHash);
  assertMediaUploadKind(input.kind);
  const now = input.now || new Date();
  if (!Number.isFinite(now.getTime())) {
    throw uploadRequestError('MEDIA_UPLOAD_REQUEST_INVALID', '时间无效');
  }

  return db().transaction(async (tx: any) => {
    const keyLock = `media-upload-key:${actorId}:${endpointScope}:${idempotencyKey}`;
    const slotGroup = getMediaUploadSlotGroup(input.kind);
    await lockPostgresAdvisory(tx, keyLock);
    await lockPostgresAdvisory(tx, `media-upload-slot:${slotGroup}`);

    const [existing] = await tx
      .select()
      .from(mediaUploadRequest)
      .where(
        and(
          eq(mediaUploadRequest.actorId, actorId),
          eq(mediaUploadRequest.endpointScope, endpointScope),
          eq(mediaUploadRequest.idempotencyKey, idempotencyKey)
        )
      )
      .limit(1)
      .for('update');

    if (existing && existing.expiresAt > now) {
      if (existing.preflightHash && existing.preflightHash !== requestHash) {
        throw uploadRequestError(
          'IDEMPOTENCY_CONFLICT',
          'Idempotency-Key 已用于其他请求'
        );
      }

      assertMediaUploadRequestStatus(existing.status);
      if (existing.status === 'succeeded') {
        if (input.preflight) {
          return {
            state: 'verify' as const,
            requestId: existing.id,
            expiresAt: existing.expiresAt,
          };
        }
        if (
          existing.requestHash !== requestHash ||
          existing.responseStatus === null
        ) {
          throw uploadRequestError(
            'IDEMPOTENCY_CONFLICT',
            'Idempotency-Key 已用于其他请求'
          );
        }
        return {
          state: 'replay' as const,
          requestId: existing.id,
          responseStatus: existing.responseStatus,
          response: parseResponseJson(existing.responseJson),
        };
      }

      if (
        existing.status === 'processing' &&
        existing.leaseExpiresAt instanceof Date &&
        existing.leaseExpiresAt > now
      ) {
        throw uploadRequestError(
          'MEDIA_UPLOAD_IN_PROGRESS',
          '相同上传请求仍在处理中'
        );
      }
    }

    if (endpointScope === 'me-attachments') {
      await assertAttachmentRateLimit(tx, actorId, now);
      if (!input.preflight) {
        await assertAttachmentPendingLimit(
          tx,
          actorId,
          input.sizeBytes || 0,
          now
        );
      }
    }
    if (endpointScope === 'me-images') {
      await assertUserImageRateLimit(tx, actorId, now);
    }

    const activeRows = await tx
      .select({ kind: mediaUploadRequest.kind })
      .from(mediaUploadRequest)
      .where(
        and(
          eq(mediaUploadRequest.status, 'processing'),
          gt(mediaUploadRequest.leaseExpiresAt, now),
          gt(mediaUploadRequest.expiresAt, now),
          inArray(mediaUploadRequest.kind, [...MEDIA_UPLOAD_KINDS])
        )
      )
      .for('update');
    const activeCount = slotCountForKind(
      activeRows.map((row: { kind: string }) => row.kind),
      input.kind
    );
    const slotLimit =
      slotGroup === 'video'
        ? MEDIA_UPLOAD_SLOT_LIMITS.video
        : MEDIA_UPLOAD_SLOT_LIMITS.nonVideo;
    if (activeCount >= slotLimit) {
      throw uploadRequestError('MEDIA_UPLOAD_BUSY', '媒体上传并发槽位已满');
    }

    const requestId = existing?.id || getUuid();
    const leaseExpiresAt = new Date(now.getTime() + MEDIA_UPLOAD_LEASE_TTL_MS);
    const expiresAt = new Date(now.getTime() + MEDIA_UPLOAD_IDEMPOTENCY_TTL_MS);
    const values = {
      actorId,
      endpointScope,
      idempotencyKey,
      preflightHash: input.preflight ? requestHash : existing?.preflightHash,
      requestHash: input.preflight ? null : requestHash,
      kind: input.kind,
      status: 'processing' as const,
      responseStatus: null,
      responseJson: null,
      leaseExpiresAt,
      expiresAt,
      updatedAt: now,
    };

    if (existing) {
      await tx
        .update(mediaUploadRequest)
        .set(values)
        .where(eq(mediaUploadRequest.id, requestId));
    } else {
      await tx.insert(mediaUploadRequest).values({
        id: requestId,
        ...values,
        createdAt: now,
      });
    }

    return { state: 'claimed' as const, requestId, leaseExpiresAt, expiresAt };
  });
}

export type FinalizeMediaUploadRequestInput = {
  requestId: string;
  requestHash: string;
  preflightHash: string;
  kind: MediaUploadKind;
  actorId: string;
  endpointScope: string;
  now?: Date;
};

export async function finalizeMediaUploadRequest(
  input: FinalizeMediaUploadRequestInput
): Promise<ClaimedMediaUploadRequest | ReplayMediaUploadRequest> {
  const requestId = assertText(input.requestId, 'requestId', 128);
  const requestHash = assertHash(input.requestHash);
  const now = input.now || new Date();

  return db().transaction(async (tx: any) => {
    const [current] = await tx
      .select()
      .from(mediaUploadRequest)
      .where(eq(mediaUploadRequest.id, requestId))
      .limit(1)
      .for('update');
    if (!current) {
      throw uploadRequestError('NOT_FOUND', '上传请求不存在');
    }
    if (
      current.actorId !== input.actorId ||
      current.endpointScope !== input.endpointScope ||
      current.kind !== input.kind
    ) {
      throw uploadRequestError(
        'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
        '上传请求状态已变化'
      );
    }
    assertMediaUploadRequestStatus(current.status);

    if (current.status === 'succeeded') {
      if (
        (current.preflightHash &&
          current.preflightHash !== input.preflightHash) ||
        current.requestHash !== requestHash ||
        current.responseStatus === null
      ) {
        throw uploadRequestError(
          'IDEMPOTENCY_CONFLICT',
          'Idempotency-Key 已用于其他请求'
        );
      }
      return {
        state: 'replay' as const,
        requestId: current.id,
        responseStatus: current.responseStatus,
        response: parseResponseJson(current.responseJson),
      };
    }

    if (current.status !== 'processing') {
      throw uploadRequestError(
        'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
        '上传请求状态已变化'
      );
    }

    if (
      current.expiresAt <= now ||
      !(current.leaseExpiresAt instanceof Date) ||
      current.leaseExpiresAt <= now
    ) {
      throw uploadRequestError(
        'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
        '上传请求租约已过期'
      );
    }

    if (
      current.preflightHash &&
      current.preflightHash !== input.preflightHash
    ) {
      throw uploadRequestError(
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key 已用于其他请求'
      );
    }

    if (current.requestHash && current.requestHash !== requestHash) {
      throw uploadRequestError(
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key 已用于其他请求'
      );
    }

    const [updated] = await tx
      .update(mediaUploadRequest)
      .set({ requestHash, updatedAt: now })
      .where(
        and(
          eq(mediaUploadRequest.id, requestId),
          eq(mediaUploadRequest.status, 'processing')
        )
      )
      .returning();
    if (!updated) {
      throw uploadRequestError(
        'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
        '上传请求状态已变化'
      );
    }
    return {
      state: 'claimed' as const,
      requestId: updated.id,
      leaseExpiresAt: updated.leaseExpiresAt,
      expiresAt: updated.expiresAt,
    };
  });
}

export type CompleteMediaUploadRequestInput = {
  requestId: string;
  responseStatus: number;
  response: unknown;
  now?: Date;
};

export async function completeMediaUploadRequest(
  input: CompleteMediaUploadRequestInput
) {
  return updateMediaUploadRequestResult({
    ...input,
    status: 'succeeded',
  });
}

export type FailMediaUploadRequestInput = CompleteMediaUploadRequestInput;

export async function failMediaUploadRequest(
  input: FailMediaUploadRequestInput
) {
  return updateMediaUploadRequestResult({ ...input, status: 'failed' });
}

async function updateMediaUploadRequestResult(input: {
  requestId: string;
  responseStatus: number;
  response: unknown;
  status: Extract<MediaUploadRequestStatus, 'succeeded' | 'failed'>;
  now?: Date;
}) {
  const requestId = assertText(input.requestId, 'requestId', 128);
  if (!Number.isInteger(input.responseStatus) || input.responseStatus < 100) {
    throw uploadRequestError('MEDIA_UPLOAD_REQUEST_INVALID', '响应状态无效');
  }
  const now = input.now || new Date();
  return db().transaction(async (tx: any) => {
    const [current] = await tx
      .select()
      .from(mediaUploadRequest)
      .where(eq(mediaUploadRequest.id, requestId))
      .limit(1)
      .for('update');
    if (!current) {
      throw uploadRequestError('NOT_FOUND', '上传请求不存在');
    }
    assertMediaUploadRequestStatus(current.status);
    if (current.status !== 'processing') {
      throw uploadRequestError(
        'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
        '上传请求状态已变化'
      );
    }
    const [updated] = await tx
      .update(mediaUploadRequest)
      .set({
        status: input.status,
        responseStatus: input.responseStatus,
        responseJson: JSON.stringify(input.response ?? null),
        leaseExpiresAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(mediaUploadRequest.id, requestId),
          eq(mediaUploadRequest.status, 'processing')
        )
      )
      .returning();
    if (!updated) {
      throw uploadRequestError(
        'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
        '上传请求状态已变化'
      );
    }
    return updated;
  });
}

export async function purgeExpiredMediaUploadRequests(now = new Date()) {
  return db().transaction(async (tx: any) => {
    const expired = await tx
      .select({ id: mediaUploadRequest.id })
      .from(mediaUploadRequest)
      .where(lte(mediaUploadRequest.expiresAt, now))
      .for('update');
    if (expired.length === 0) return 0;
    await tx.delete(mediaUploadRequest).where(
      inArray(
        mediaUploadRequest.id,
        expired.map((row: { id: string }) => row.id)
      )
    );
    return expired.length;
  });
}
