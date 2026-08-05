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

export function mediaManifestObjectKey(assetId: string, attemptId?: string) {
  const prefix = `media/hls/${safeSegment(assetId, 'assetId')}`;
  return attemptId
    ? `${prefix}/${safeSegment(attemptId, 'attemptId')}/index.m3u8`
    : `${prefix}/index.m3u8`;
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

export function mediaSegmentObjectKey(
  assetId: string,
  segmentName: string,
  attemptId?: string
) {
  if (!/^segment-\d{5}\.ts$/.test(segmentName)) {
    throw mediaKeyError('HLS 分片路径无效');
  }
  const prefix = `media/hls/${safeSegment(assetId, 'assetId')}`;
  return attemptId
    ? `${prefix}/${safeSegment(attemptId, 'attemptId')}/${segmentName}`
    : `${prefix}/${segmentName}`;
}

export function mediaSegmentObjectKeyForManifest(
  assetId: string,
  manifestKey: string,
  segmentName: string
) {
  const prefix = mediaHlsObjectPrefixForManifest(assetId, manifestKey);
  return `${prefix}${mediaSegmentObjectKey(assetId, segmentName).split('/').at(-1)}`;
}

export function mediaHlsObjectPrefixForManifest(
  assetId: string,
  manifestKey: string
) {
  const legacyManifest = mediaManifestObjectKey(assetId);
  if (manifestKey === legacyManifest)
    return legacyManifest.slice(0, -'index.m3u8'.length);
  const prefix = `media/hls/${safeSegment(assetId, 'assetId')}/`;
  if (!manifestKey.startsWith(prefix) || !manifestKey.endsWith('/index.m3u8')) {
    throw mediaKeyError('HLS Manifest Key 与资产不匹配');
  }
  const generation = manifestKey.slice(prefix.length, -'/index.m3u8'.length);
  const generationParts = generation.split('/');
  const isLegacyAttempt =
    generationParts.length === 1 &&
    safeSegment(generationParts[0], 'attemptId');
  const isTraceableAttempt =
    generationParts.length === 2 &&
    generationParts[0].startsWith('job-') &&
    generationParts[1].startsWith('attempt-') &&
    safeSegment(generationParts[0], 'jobId') &&
    safeSegment(generationParts[1], 'attempt');
  if (!isLegacyAttempt && !isTraceableAttempt) {
    throw mediaKeyError('HLS Manifest Key generation 无效');
  }
  return `${prefix}${generation}/`;
}

export function isManagedHlsAssetKeySet(input: {
  assetId: string;
  sourceKey: string;
  manifestKey: string | null;
}) {
  try {
    const sourceParts = input.sourceKey.split('/');
    if (
      sourceParts.length !== 4 ||
      sourceParts[0] !== 'media' ||
      sourceParts[1] !== 'source' ||
      sourceParts[2] !== safeSegment(input.assetId, 'assetId') ||
      !/^original\.[a-z0-9]+$/.test(sourceParts[3]) ||
      !input.manifestKey
    ) {
      return false;
    }
    mediaHlsObjectPrefixForManifest(input.assetId, input.manifestKey);
    return true;
  } catch {
    return false;
  }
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
