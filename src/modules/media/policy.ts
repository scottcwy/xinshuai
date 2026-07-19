export const MEDIA_BUCKET_CLASSES = [
  'public-assets',
  'private-business',
  'backup',
] as const;

export type MediaBucketClass = (typeof MEDIA_BUCKET_CLASSES)[number];

export const MEDIA_ASSET_STATUSES = ['processing', 'ready', 'failed'] as const;
export type MediaAssetStatus = (typeof MEDIA_ASSET_STATUSES)[number];

export const MEDIA_JOB_STATUSES = [
  'pending',
  'running',
  'succeeded',
  'failed',
] as const;
export type MediaJobStatus = (typeof MEDIA_JOB_STATUSES)[number];

export const MEDIA_MAX_JOB_ATTEMPTS = 3;

export const MEDIA_UPLOAD_KINDS = ['image', 'video', 'attachment'] as const;
export type MediaUploadKind = (typeof MEDIA_UPLOAD_KINDS)[number];

export const MEDIA_UPLOAD_REQUEST_STATUSES = [
  'processing',
  'succeeded',
  'failed',
] as const;
export type MediaUploadRequestStatus =
  (typeof MEDIA_UPLOAD_REQUEST_STATUSES)[number];

export const MEDIA_UPLOAD_SLOT_LIMITS = {
  video: 1,
  nonVideo: 4,
} as const;

export const MEDIA_UPLOAD_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const MEDIA_UPLOAD_LEASE_TTL_MS = 2 * 60 * 1000;

type MediaPolicyError = Error & { code: string };

function mediaPolicyError(code: string, message: string): MediaPolicyError {
  const error = new Error(message) as MediaPolicyError;
  error.code = code;
  return error;
}

function assertNonEmpty(value: string, code: string, message: string) {
  if (!value.trim()) throw mediaPolicyError(code, message);
}

export function assertMediaUploadKind(
  value: string
): asserts value is MediaUploadKind {
  if (!MEDIA_UPLOAD_KINDS.includes(value as MediaUploadKind)) {
    throw mediaPolicyError('MEDIA_KIND_INVALID', '上传媒体类型无效');
  }
}

export function assertMediaUploadRequestStatus(
  value: string
): asserts value is MediaUploadRequestStatus {
  if (
    !MEDIA_UPLOAD_REQUEST_STATUSES.includes(value as MediaUploadRequestStatus)
  ) {
    throw mediaPolicyError('MEDIA_UPLOAD_REQUEST_INVALID', '上传请求状态无效');
  }
}

export function getMediaUploadSlotGroup(
  kind: MediaUploadKind
): 'video' | 'nonVideo' {
  return kind === 'video' ? 'video' : 'nonVideo';
}

export function assertMediaBucketClass(
  value: string
): asserts value is MediaBucketClass {
  if (!MEDIA_BUCKET_CLASSES.includes(value as MediaBucketClass)) {
    throw mediaPolicyError('MEDIA_BUCKET_INVALID', '媒体 Bucket 分类无效');
  }
}

export function assertMediaAssetStatus(
  value: string
): asserts value is MediaAssetStatus {
  if (!MEDIA_ASSET_STATUSES.includes(value as MediaAssetStatus)) {
    throw mediaPolicyError('MEDIA_ASSET_STATUS_INVALID', '媒体资产状态无效');
  }
}

export function assertMediaJobStatus(
  value: string
): asserts value is MediaJobStatus {
  if (!MEDIA_JOB_STATUSES.includes(value as MediaJobStatus)) {
    throw mediaPolicyError('MEDIA_JOB_STATUS_INVALID', '媒体任务状态无效');
  }
}

export function assertMediaKind(value: string) {
  assertNonEmpty(value, 'MEDIA_KIND_REQUIRED', '媒体 kind 不能为空');
}

export function assertMediaAssetTransition(
  from: string,
  to: string
): asserts to is MediaAssetStatus {
  assertMediaAssetStatus(from);
  assertMediaAssetStatus(to);

  const allowed: Record<MediaAssetStatus, readonly MediaAssetStatus[]> = {
    processing: ['ready', 'failed'],
    ready: [],
    failed: ['processing'],
  };
  if (!allowed[from].includes(to)) {
    throw mediaPolicyError(
      'MEDIA_ASSET_TRANSITION_INVALID',
      `媒体资产不允许从 ${from} 转移到 ${to}`
    );
  }
}

export function assertMediaJobTransition(
  from: string,
  to: string
): asserts to is MediaJobStatus {
  assertMediaJobStatus(from);
  assertMediaJobStatus(to);

  const allowed: Record<MediaJobStatus, readonly MediaJobStatus[]> = {
    pending: ['running'],
    running: ['pending', 'succeeded', 'failed'],
    succeeded: [],
    failed: [],
  };
  if (!allowed[from].includes(to)) {
    throw mediaPolicyError(
      'MEDIA_JOB_TRANSITION_INVALID',
      `媒体任务不允许从 ${from} 转移到 ${to}`
    );
  }
}

export function assertAutomaticRetryAllowed(attempts: number) {
  assertMediaJobAttempts(attempts);
  if (attempts >= MEDIA_MAX_JOB_ATTEMPTS) {
    throw mediaPolicyError(
      'MEDIA_RETRY_EXHAUSTED',
      '媒体任务已达到自动重试上限'
    );
  }
}

export function assertMediaJobAttempts(attempts: number) {
  if (
    !Number.isInteger(attempts) ||
    attempts < 0 ||
    attempts > MEDIA_MAX_JOB_ATTEMPTS
  ) {
    throw mediaPolicyError('MEDIA_ATTEMPTS_INVALID', '媒体任务尝试次数无效');
  }
}
