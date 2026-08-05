import {
  mediaSegmentObjectKey,
  mediaSegmentObjectKeyForManifest,
} from './keys';
import { createR2SignedGetUrl, readR2ObjectText } from './r2';

export const HLS_SEGMENT_URL_TTL_SECONDS = 15 * 60;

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
  manifestKey: string;
}) {
  const manifest = await readR2ObjectText({
    bucketClass: 'private-business',
    key: input.manifestKey,
  });
  return rewriteHlsManifest({
    assetId: input.assetId,
    manifestKey: input.manifestKey,
    manifest,
  });
}
