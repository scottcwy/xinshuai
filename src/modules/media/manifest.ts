import {
  assertKeyBucketClass,
  mediaHlsObjectPrefixForManifest,
  mediaSegmentObjectKey,
  mediaSegmentObjectKeyForManifest,
} from './keys';
import {
  createR2SignedGetUrl,
  r2ObjectStore,
  readR2ObjectText,
  type R2ObjectStore,
} from './r2';

export const HLS_SEGMENT_URL_TTL_SECONDS = 24 * 60 * 60; // 覆盖最长视频，避免播放中途签名过期
export const HLS_OBJECT_VERIFY_CONCURRENCY = 8;

type ManifestError = Error & { code: string };

function manifestError(code: string, message: string): ManifestError {
  const error = new Error(message) as ManifestError;
  error.code = code;
  return error;
}

function assertSegmentName(value: string) {
  if (!/^segment-\d{5}\.ts(?:\?.*)?$/.test(value)) {
    throw manifestError('MEDIA_MANIFEST_INVALID', 'HLS 分片路径无效');
  }
  return value.split('?')[0];
}

export function parseHlsSegmentNames(manifest: string) {
  const lines = manifest.split(/\r?\n/);
  if (!lines.some((line) => line.trim() === '#EXTM3U')) {
    throw manifestError('MEDIA_MANIFEST_INVALID', 'HLS manifest 无效');
  }

  const segmentNames: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    segmentNames.push(assertSegmentName(trimmed));
  }
  if (segmentNames.length === 0) {
    throw manifestError('MEDIA_MANIFEST_INVALID', 'HLS manifest 缺少分片');
  }
  return [...new Set(segmentNames)];
}

export type HlsObjectStore = Pick<R2ObjectStore, 'headObject'> & {
  readObjectText?: (input: {
    bucketClass: 'private-business';
    key: string;
    signal?: AbortSignal;
  }) => Promise<string>;
};

function assertHlsKeys(input: {
  assetId: string;
  sourceKey: string;
  manifestKey: string;
}) {
  if (typeof input.sourceKey !== 'string' || !input.sourceKey.trim()) {
    throw manifestError('MEDIA_HLS_OBJECT_MISSING', '媒体源文件对象不存在');
  }
  try {
    assertKeyBucketClass(input.sourceKey, 'private-business');
  } catch {
    throw manifestError(
      'MEDIA_HLS_SOURCE_KEY_INVALID',
      '媒体源文件对象 Key 与资产不一致'
    );
  }
  if (!input.sourceKey.startsWith(`media/source/${input.assetId}/`)) {
    throw manifestError(
      'MEDIA_HLS_SOURCE_KEY_INVALID',
      '媒体源文件对象 Key 与资产不一致'
    );
  }
  if (typeof input.manifestKey !== 'string' || !input.manifestKey.trim()) {
    throw manifestError(
      'MEDIA_HLS_MANIFEST_KEY_INVALID',
      '媒体 manifest 对象 Key 无效'
    );
  }
  try {
    mediaHlsObjectPrefixForManifest(input.assetId, input.manifestKey);
  } catch {
    throw manifestError(
      'MEDIA_HLS_MANIFEST_KEY_INVALID',
      '媒体 manifest 对象 Key 与资产不一致'
    );
  }
}

export async function assertHlsObjectSet(input: {
  assetId: string;
  sourceKey: string;
  manifestKey: string;
  manifest: string;
  objectStore: HlsObjectStore;
  signal?: AbortSignal;
  verifySegments?: boolean;
}) {
  assertHlsKeys(input);

  const segmentNames = parseHlsSegmentNames(input.manifest);
  const sourceExists = await input.objectStore.headObject({
    bucketClass: 'private-business',
    key: input.sourceKey,
    signal: input.signal,
  });
  if (!sourceExists) {
    throw manifestError('MEDIA_HLS_OBJECT_MISSING', '媒体源文件对象不存在');
  }

  const manifestExists = await input.objectStore.headObject({
    bucketClass: 'private-business',
    key: input.manifestKey,
    signal: input.signal,
  });
  if (!manifestExists) {
    throw manifestError('MEDIA_HLS_OBJECT_MISSING', 'HLS manifest 对象不存在');
  }

  if (input.verifySegments !== false) {
    for (
      let offset = 0;
      offset < segmentNames.length;
      offset += HLS_OBJECT_VERIFY_CONCURRENCY
    ) {
      const batch = segmentNames.slice(
        offset,
        offset + HLS_OBJECT_VERIFY_CONCURRENCY
      );
      const segmentExists = await Promise.all(
        batch.map(async (segmentName) => ({
          segmentName,
          exists: await input.objectStore.headObject({
            bucketClass: 'private-business',
            key: mediaSegmentObjectKeyForManifest(
              input.assetId,
              input.manifestKey,
              segmentName
            ),
            signal: input.signal,
          }),
        }))
      );
      const missing = segmentExists.find((segment) => !segment.exists);
      if (missing) {
        throw manifestError(
          'MEDIA_HLS_OBJECT_MISSING',
          `HLS 分片对象不存在：${missing.segmentName}`
        );
      }
    }
  }
  return segmentNames;
}

export async function readVerifiedHlsManifest(input: {
  assetId: string;
  sourceKey: string;
  manifestKey: string;
  objectStore?: HlsObjectStore;
  signal?: AbortSignal;
  verifySegments?: boolean;
}) {
  assertHlsKeys(input);
  const objectStore = input.objectStore || r2ObjectStore;
  const readObjectText =
    input.objectStore?.readObjectText ||
    ((readInput: {
      bucketClass: 'private-business';
      key: string;
      signal?: AbortSignal;
    }) => readR2ObjectText(readInput));
  let manifest: string;
  try {
    manifest = await readObjectText({
      bucketClass: 'private-business',
      key: input.manifestKey,
      signal: input.signal,
    });
  } catch (error) {
    if ((error as { code?: string })?.code === 'MEDIA_OBJECT_NOT_FOUND') {
      throw manifestError(
        'MEDIA_HLS_OBJECT_MISSING',
        'HLS manifest 对象不存在'
      );
    }
    throw error;
  }

  await assertHlsObjectSet({
    ...input,
    manifest,
    objectStore,
    signal: input.signal,
  });
  return manifest;
}

export async function rewriteHlsManifest(input: {
  manifest: string;
  assetId: string;
  manifestKey?: string;
  signSegment?: (key: string) => Promise<string>;
}) {
  const signSegment =
    input.signSegment ||
    ((key: string) =>
      createR2SignedGetUrl({
        bucketClass: 'private-business',
        key,
        expiresInSeconds: HLS_SEGMENT_URL_TTL_SECONDS,
      }));
  const lines = input.manifest.split(/\r?\n/);
  const rewritten: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      rewritten.push(line);
      continue;
    }
    const segmentName = assertSegmentName(trimmed);
    const segmentKey = input.manifestKey
      ? mediaSegmentObjectKeyForManifest(
          input.assetId,
          input.manifestKey,
          segmentName
        )
      : mediaSegmentObjectKey(input.assetId, segmentName);
    rewritten.push(await signSegment(segmentKey));
  }
  return rewritten.join('\n');
}

export async function getSignedHlsManifest(input: {
  assetId: string;
  sourceKey: string;
  manifestKey: string;
}) {
  const manifest = await readVerifiedHlsManifest(input);
  return rewriteHlsManifest({
    assetId: input.assetId,
    manifestKey: input.manifestKey,
    manifest,
  });
}
