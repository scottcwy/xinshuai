import { assertMediaBucketClass, type MediaBucketClass } from './policy';

export const PUBLIC_MEDIA_SCOPES = [
  'home',
  'portfolio',
  'team',
  'brands',
] as const;

export type PublicMediaScope = (typeof PUBLIC_MEDIA_SCOPES)[number];

type MediaKeyError = Error & { code: string };

function mediaKeyError(message: string): MediaKeyError {
  const error = new Error(message) as MediaKeyError;
  error.code = 'MEDIA_KEY_INVALID';
  return error;
}

function safeSegment(value: string, label: string) {
  if (
    value === '.' ||
    value === '..' ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)
  ) {
    throw mediaKeyError(`${label} 包含非法路径字符`);
  }
  return value;
}

function extension(value: string) {
  const normalized = value.replace(/^\./, '').toLowerCase();
  if (!/^[a-z0-9]+$/.test(normalized)) {
    throw mediaKeyError('媒体扩展名无效');
  }
  return normalized;
}

function assertScope(value: string): asserts value is PublicMediaScope {
  if (!PUBLIC_MEDIA_SCOPES.includes(value as PublicMediaScope)) {
    throw mediaKeyError('公开媒体路径 scope 无效');
  }
}

export function publicAssetObjectKey(
  scope: string,
  contentId: string,
  random: string,
  fileExtension: string
) {
  assertScope(scope);
  return `site/${scope}/${safeSegment(contentId, 'contentId')}/${safeSegment(random, 'random')}.${extension(fileExtension)}`;
}

export function mediaSourceObjectKey(assetId: string, fileExtension: string) {
  return `media/source/${safeSegment(assetId, 'assetId')}/original.${extension(fileExtension)}`;
}

export function mediaManifestObjectKey(assetId: string) {
  return `media/hls/${safeSegment(assetId, 'assetId')}/index.m3u8`;
}

export function mediaJobManifestObjectKey(
  assetId: string,
  jobId: string,
  attempt: number
) {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw mediaKeyError('媒体任务尝试次数无效');
  }
  return `media/hls/${safeSegment(assetId, 'assetId')}/job-${safeSegment(jobId, 'jobId')}/attempt-${attempt}/index.m3u8`;
}

export function mediaJobSegmentObjectKey(
  manifestKey: string,
  segmentName: string
) {
  if (!/^segment-\d{5}\.ts$/.test(segmentName)) {
    throw mediaKeyError('HLS 分片路径无效');
  }
  if (!manifestKey.endsWith('/index.m3u8')) {
    throw mediaKeyError('HLS manifest 路径无效');
  }
  return `${manifestKey.slice(0, -'index.m3u8'.length)}${segmentName}`;
}

export function mediaSegmentObjectKey(assetId: string, segmentName: string) {
  if (!/^segment-\d{5}\.ts$/.test(segmentName)) {
    throw mediaKeyError('HLS 分片路径无效');
  }
  return `media/hls/${safeSegment(assetId, 'assetId')}/${segmentName}`;
}

export function assignmentMediaObjectKey(
  actorId: string,
  assetId: string,
  fileExtension: string
) {
  return `assignment-media/${safeSegment(actorId, 'actorId')}/${safeSegment(assetId, 'assetId')}/original.${extension(fileExtension)}`;
}

export function attachmentObjectKey(
  userId: string,
  assetId: string,
  fileExtension: string
) {
  return `attachments/${safeSegment(userId, 'userId')}/${safeSegment(assetId, 'assetId')}/original.${extension(fileExtension)}`;
}

export function backupObjectKey(date: string) {
  return `postgres/${safeSegment(date, 'date')}/staraigc.dump`;
}

export function assertKeyBucketClass(key: string, bucketClass: string) {
  assertMediaBucketClass(bucketClass);
  if (
    !key ||
    key !== key.trim() ||
    key.includes('\\') ||
    key
      .split('/')
      .some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw mediaKeyError('对象 Key 包含非法路径片段');
  }

  const expected: Array<[string, MediaBucketClass]> = [
    ['media/source/', 'private-business'],
    ['media/hls/', 'private-business'],
    ['attachments/', 'private-business'],
    ['assignment-media/', 'private-business'],
    ['site/', 'public-assets'],
    ['postgres/', 'backup'],
  ];
  const match = expected.find(([prefix]) => key.startsWith(prefix));
  if (!match || match[1] !== bucketClass) {
    throw mediaKeyError('对象 Key 与 Bucket 分类不匹配');
  }
}
