import { envConfigs } from '@/config';
import {
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import {
  assertMediaTitle,
  MEDIA_UPLOAD_LIMITS,
} from '@/modules/media/validation';
import { hasPermission } from '@/modules/rbac/service';

import {
  authorizeDirectVideoUpload,
  cancelDirectVideoUpload,
  confirmDirectVideoUpload,
  directVideoObjectKey,
  type AuthorizeDirectVideoUploadInput,
  type CancelDirectVideoUploadInput,
  type ConfirmDirectVideoUploadInput,
  type DirectVideoAuthorization,
} from './direct-upload';

export const ADMIN_VIDEO_MAX_BYTES = MEDIA_UPLOAD_LIMITS.video;

function adminAuditContext(input: {
  tx: any;
  actorId: string;
  action: string;
  resourceId: string;
  before?: Record<string, unknown> | null;
  after: Record<string, unknown>;
  now: Date;
  auditContext?: AuditContext;
}) {
  return writeAuditLogInTransaction(input.tx, {
    actorId: input.actorId,
    action: input.action,
    resourceType: 'media_asset',
    resourceId: input.resourceId,
    before: input.before || null,
    after: input.after,
    auditContext: input.auditContext,
    createdAt: input.now,
  });
}

export type AuthorizeAdminVideoUploadInput = Omit<
  AuthorizeDirectVideoUploadInput,
  | 'scopeType'
  | 'scopeId'
  | 'scopeIdForAsset'
  | 'title'
  | 'maxBytes'
  | 'ownerUserId'
  | 'keyFactory'
  | 'validateScope'
  | 'assertQuota'
  | 'audit'
  | 'codes'
> & {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  title: unknown;
  idempotencyKey: string;
  auditContext?: AuditContext;
  now?: Date;
};

export async function authorizeAdminVideoUpload(
  input: AuthorizeAdminVideoUploadInput
): Promise<DirectVideoAuthorization> {
  assertAdminVideoStorageConfiguration();
  const title = assertMediaTitle(input.title);
  return authorizeDirectVideoUpload({
    actorId: input.actorId,
    scopeType: 'admin-media',
    scopeIdForAsset: (assetId) => assetId,
    idempotencyScope: 'direct-video:admin-media',
    idempotencyKey: input.idempotencyKey,
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    title,
    maxBytes: ADMIN_VIDEO_MAX_BYTES,
    ownerUserId: null,
    keyFactory: ({ assetId, extension }) =>
      directVideoObjectKey('admin-media', input.actorId, assetId, extension),
    validateScope: async () => undefined,
    audit: (auditInput) =>
      adminAuditContext({
        ...auditInput,
        action: 'media.video.authorize',
        auditContext: input.auditContext,
      }),
    codes: {
      invalid: 'MEDIA_MIME_MISMATCH',
      limit: 'MEDIA_SIZE_LIMIT',
    },
    now: input.now,
  });
}

export type ConfirmAdminVideoUploadInput = Omit<
  ConfirmDirectVideoUploadInput,
  | 'scopeType'
  | 'jobKind'
  | 'allowAdminOverride'
  | 'canOverrideSession'
  | 'validateScope'
  | 'assertQuota'
  | 'audit'
> & {
  auditContext?: AuditContext;
};

export async function confirmAdminVideoUpload(
  input: ConfirmAdminVideoUploadInput
) {
  return confirmDirectVideoUpload({
    sessionId: input.sessionId,
    actorId: input.actorId,
    scopeType: 'admin-media',
    jobKind: 'transcode',
    allowAdminOverride: true,
    canOverrideSession: async (_tx, actorId) =>
      hasPermission(actorId, 'media.write'),
    validateScope: async () => undefined,
    audit: (auditInput) =>
      adminAuditContext({
        ...auditInput,
        action: 'media.video.confirm',
        auditContext: input.auditContext,
      }),
    objectStore: input.objectStore,
    headObject: input.headObject,
    now: input.now,
  });
}

export type CancelAdminVideoUploadInput = Omit<
  CancelDirectVideoUploadInput,
  | 'scopeType'
  | 'allowAdminOverride'
  | 'canOverrideSession'
  | 'validateScope'
  | 'audit'
> & {
  auditContext?: AuditContext;
};

export async function cancelAdminVideoUpload(
  input: CancelAdminVideoUploadInput
) {
  return cancelDirectVideoUpload({
    sessionId: input.sessionId,
    actorId: input.actorId,
    scopeType: 'admin-media',
    allowAdminOverride: true,
    canOverrideSession: async (_tx, actorId) =>
      hasPermission(actorId, 'media.write'),
    reason: input.reason,
    validateScope: async () => undefined,
    audit: (auditInput) =>
      adminAuditContext({
        ...auditInput,
        action: 'media.video.cancel',
        auditContext: input.auditContext,
      }),
    objectStore: input.objectStore,
    now: input.now,
  });
}

export function assertAdminVideoStorageConfiguration() {
  if (
    !envConfigs.cos_bucket.trim() ||
    !envConfigs.cos_region.trim() ||
    !envConfigs.r2_private_bucket.trim() ||
    !envConfigs.r2_private_region.trim() ||
    envConfigs.cos_bucket.trim() !== envConfigs.r2_private_bucket.trim() ||
    envConfigs.cos_region.trim() !== envConfigs.r2_private_region.trim()
  ) {
    const error = new Error(
      'COS_BUCKET、COS_REGION 必须与私有业务 Bucket 配置一致'
    ) as Error & { code: string };
    error.code = 'COS_STS_UNAVAILABLE';
    throw error;
  }
}
