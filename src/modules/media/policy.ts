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

export const MEDIA_MAX_JOB_ATTEMPTS = 4;

/** 用户主动取消处理中任务的稳定错误码（media-task-cancel-v1 §2.1）。 */
export const MEDIA_JOB_CANCELLED = 'MEDIA_JOB_CANCELLED';

// 自动重试指数退避（毫秒）：attempts=1 失败后等 30s 重试，attempts=2 后等
// 2min，attempts=3 后等 5min；attempts=4（耗尽）为最终失败，不再调度。
export const MEDIA_JOB_RETRY_BACKOFF_MS = [
  30 * 1000,
  2 * 60 * 1000,
  5 * 60 * 1000,
] as const;

export const MEDIA_UPLOAD_KINDS = ['image', 'video'] as const;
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
// 上传请求租约覆盖 multipart body 接收（parse）阶段；5GB @1.4MB/s 以上才可能
// 在 60min 内完成，弱网边界走 COS 直传主路径（media-worker-size-budget-v1 §3.6）。
export const MEDIA_UPLOAD_LEASE_TTL_MS = 60 * 60 * 1000;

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

/** 已失败的 attempts 次之后、下一次自动重试前的等待时长（指数退避）。 */
export function computeMediaJobRetryDelayMs(attempts: number): number {
  assertMediaJobAttempts(attempts);
  if (attempts < 1) {
    throw mediaPolicyError(
      'MEDIA_ATTEMPTS_INVALID',
      '媒体任务退避时长要求至少失败过 1 次'
    );
  }
  if (attempts >= MEDIA_MAX_JOB_ATTEMPTS) return 0;
  return (
    MEDIA_JOB_RETRY_BACKOFF_MS[attempts - 1] ??
    MEDIA_JOB_RETRY_BACKOFF_MS[MEDIA_JOB_RETRY_BACKOFF_MS.length - 1] ??
    0
  );
}
