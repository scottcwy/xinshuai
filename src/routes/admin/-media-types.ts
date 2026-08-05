type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};
}

function stringValue(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function nullableString(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function numberValue(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export interface AdminMediaAsset {
  id: string;
  kind: 'image' | 'video';
  title: string;
  status: 'processing' | 'ready' | 'failed';
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  createdBy: string;
  publicUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AdminMediaJob {
  id: string;
  assetId: string;
  kind: string;
  status: string;
  attempts: number;
  leaseExpiresAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export function normalizeAdminMediaAsset(input: unknown): AdminMediaAsset {
  const value = record(input);
  const kind = value.kind === 'video' ? 'video' : 'image';
  const status =
    value.status === 'ready' || value.status === 'failed'
      ? value.status
      : 'processing';
  return {
    id: stringValue(value.id),
    kind,
    title: stringValue(value.title),
    status,
    originalName: stringValue(value.originalName ?? value.original_name),
    mimeType: stringValue(value.mimeType ?? value.mime_type),
    sizeBytes: numberValue(value.sizeBytes ?? value.size_bytes),
    durationSeconds:
      typeof (value.durationSeconds ?? value.duration_seconds) === 'number'
        ? Number(value.durationSeconds ?? value.duration_seconds)
        : null,
    createdBy: stringValue(value.createdBy ?? value.created_by),
    publicUrl: nullableString(value.publicUrl ?? value.public_url),
    errorCode: nullableString(value.errorCode ?? value.error_code),
    errorMessage: nullableString(value.errorMessage ?? value.error_message),
    createdAt: nullableString(value.createdAt ?? value.created_at),
    updatedAt: nullableString(value.updatedAt ?? value.updated_at),
  };
}

export function normalizeAdminMediaJob(input: unknown): AdminMediaJob {
  const value = record(input);
  return {
    id: stringValue(value.id),
    assetId: stringValue(value.assetId ?? value.asset_id),
    kind: stringValue(value.kind),
    status: stringValue(value.status),
    attempts: numberValue(value.attempts),
    leaseExpiresAt: nullableString(
      value.leaseExpiresAt ?? value.lease_expires_at
    ),
    errorCode: nullableString(value.errorCode ?? value.error_code),
    errorMessage: nullableString(value.errorMessage ?? value.error_message),
    startedAt: nullableString(value.startedAt ?? value.started_at),
    finishedAt: nullableString(value.finishedAt ?? value.finished_at),
    createdAt: nullableString(value.createdAt ?? value.created_at),
    updatedAt: nullableString(value.updatedAt ?? value.updated_at),
  };
}

export function assertRetryMediaJobResponse(
  input: unknown,
  expectedAssetId: string
) {
  const job = normalizeAdminMediaJob(input);
  if (
    !job.id ||
    !expectedAssetId ||
    job.assetId !== expectedAssetId ||
    job.kind !== 'transcode' ||
    (job.status !== 'pending' && job.status !== 'running') ||
    !Number.isInteger(job.attempts) ||
    job.attempts < 0
  ) {
    throw new Error('媒体任务重试响应无效');
  }
  return job;
}

export function normalizeAdminMediaJobList(input: unknown): {
  items: AdminMediaJob[];
  total: number;
  page: number;
  pageSize: number;
} {
  const value = record(input);
  return {
    items: Array.isArray(value.items)
      ? value.items.map(normalizeAdminMediaJob)
      : [],
    total: numberValue(value.total),
    page: numberValue(value.page, 1),
    pageSize: numberValue(value.pageSize ?? value.page_size, 20),
  };
}

export function formatMediaBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024)
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatMediaDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}
