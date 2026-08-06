import {
  MEDIA_JOB_STATUSES,
  type MediaJobStatus,
} from '@/modules/media/policy';

export const MEDIA_JOB_KINDS = ['transcode', 'video-scan'] as const;
export type MediaJobKind = (typeof MEDIA_JOB_KINDS)[number];

export interface AdminMediaJobFilters {
  status?: MediaJobStatus;
  kind?: MediaJobKind;
  assetId?: string;
}

type MediaJobListError = Error & { code: 'VALIDATION_ERROR' };

function listError(message: string): MediaJobListError {
  const error = new Error(message) as MediaJobListError;
  error.code = 'VALIDATION_ERROR';
  return error;
}

export function parseAdminMediaJobFilters(
  searchParams: URLSearchParams
): AdminMediaJobFilters {
  const rawStatus = searchParams.get('status')?.trim() || undefined;
  const rawKind = searchParams.get('kind')?.trim() || undefined;
  const assetId = searchParams.get('assetId')?.trim() || undefined;

  if (rawStatus && !MEDIA_JOB_STATUSES.includes(rawStatus as MediaJobStatus)) {
    throw listError('status 参数无效');
  }
  if (rawKind && !MEDIA_JOB_KINDS.includes(rawKind as MediaJobKind)) {
    throw listError('kind 参数无效');
  }
  if (assetId && assetId.length > 191) {
    throw listError('assetId 不能超过 191 个字符');
  }

  return {
    status: rawStatus as MediaJobStatus | undefined,
    kind: rawKind as MediaJobKind | undefined,
    assetId,
  };
}
