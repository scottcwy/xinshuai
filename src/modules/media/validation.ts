import { open, rm } from 'node:fs/promises';

export const MEDIA_UPLOAD_LIMITS = {
  image: 10 * 1024 * 1024,
  attachment: 50 * 1024 * 1024,
  video: 4 * 1024 * 1024 * 1024,
} as const;

export const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
] as const;

export const ALLOWED_VIDEO_MIMES = ['video/mp4', 'video/webm'] as const;

export const ALLOWED_ATTACHMENT_MIMES = [
  ...ALLOWED_IMAGE_MIMES,
  'application/pdf',
  ...ALLOWED_VIDEO_MIMES,
] as const;

export type MediaUploadKind = keyof typeof MEDIA_UPLOAD_LIMITS;

type MediaValidationError = Error & { code: string };

function mediaValidationError(
  code: string,
  message: string
): MediaValidationError {
  const error = new Error(message) as MediaValidationError;
  error.code = code;
  return error;
}

export function assertUploadKind(
  value: string
): asserts value is MediaUploadKind {
  if (!(value in MEDIA_UPLOAD_LIMITS)) {
    throw mediaValidationError('MEDIA_KIND_INVALID', '上传媒体 kind 无效');
  }
}

export function assertUploadSize(kind: string, sizeBytes: number) {
  assertUploadKind(kind);
  if (!Number.isInteger(sizeBytes) || sizeBytes < 0) {
    throw mediaValidationError('MEDIA_SIZE_INVALID', '上传媒体大小无效');
  }
  if (sizeBytes > MEDIA_UPLOAD_LIMITS[kind]) {
    throw mediaValidationError('MEDIA_SIZE_LIMIT', '上传媒体超过大小限制');
  }
}

export function assertMediaTitle(value: unknown) {
  if (typeof value !== 'string') {
    throw mediaValidationError('MEDIA_TITLE_INVALID', '媒体标题无效');
  }
  const normalized = value.trim();
  if (
    normalized.length < 1 ||
    normalized.length > 200 ||
    /[\u0000-\u001f\u007f]/.test(normalized) ||
    /<[^>]*>/.test(normalized)
  ) {
    throw mediaValidationError('MEDIA_TITLE_INVALID', '媒体标题无效');
  }
  return normalized;
}

export function assertAllowedUploadMime(kind: string, mime: string) {
  const normalized = normalizeMime(mime);
  const allowed =
    kind === 'image'
      ? ALLOWED_IMAGE_MIMES
      : kind === 'attachment'
        ? ALLOWED_ATTACHMENT_MIMES
        : kind === 'video'
          ? ALLOWED_VIDEO_MIMES
          : [];
  const allAllowed = [
    ...ALLOWED_IMAGE_MIMES,
    ...ALLOWED_ATTACHMENT_MIMES,
    ...ALLOWED_VIDEO_MIMES,
  ];
  if (!allAllowed.includes(normalized as never)) {
    throw mediaValidationError('MEDIA_MIME_UNKNOWN', '文件 MIME 类型无法识别');
  }
  if (!allowed.includes(normalized as never)) {
    throw mediaValidationError(
      'MEDIA_MIME_MISMATCH',
      '文件 MIME 与上传类型不匹配'
    );
  }
  return normalized;
}

function normalizeMime(value: string) {
  return typeof value === 'string'
    ? value.split(';', 1)[0].trim().toLowerCase()
    : '';
}

export function assertRealMimeMatches(
  declaredMime: string,
  detectedMime: string
) {
  const declared = normalizeMime(declaredMime);
  const detected = normalizeMime(detectedMime);
  if (!declared || !detected || declared !== detected) {
    throw mediaValidationError('MEDIA_MIME_MISMATCH', '文件 MIME 与声明不一致');
  }
  if (declared === 'image/svg+xml') {
    throw mediaValidationError('MEDIA_SVG_FORBIDDEN', 'V1 不允许 SVG 文件');
  }
}

export function detectMimeFromHeader(header: Uint8Array): string | null {
  const startsWith = (...bytes: number[]) =>
    bytes.every((value, index) => header[index] === value);

  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return 'image/png';
  }
  if (startsWith(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (
    startsWith(0x52, 0x49, 0x46, 0x46) &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (startsWith(0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  if (
    header.length >= 12 &&
    header[4] === 0x66 &&
    header[5] === 0x74 &&
    header[6] === 0x79 &&
    header[7] === 0x70
  ) {
    return 'video/mp4';
  }
  if (startsWith(0x1a, 0x45, 0xdf, 0xa3)) return 'video/webm';
  return null;
}

export function assertDetectedMime(header: Uint8Array, declaredMime: string) {
  const detected = detectMimeFromHeader(header);
  if (!detected) {
    throw mediaValidationError('MEDIA_MIME_UNKNOWN', '无法识别文件真实 MIME');
  }
  assertRealMimeMatches(declaredMime, detected);
  return detected;
}

export type MalwareScanResult = {
  status: 'clean' | 'infected' | 'unavailable' | 'error';
  signature?: string;
};

export type ClamAvScanner = {
  scan(filePath: string, signal?: AbortSignal): Promise<MalwareScanResult>;
};

export function assertClamAvClean(result: MalwareScanResult) {
  if (result.status === 'clean') return;
  if (result.status === 'infected') {
    throw mediaValidationError(
      'MEDIA_MALWARE_DETECTED',
      result.signature
        ? `ClamAV 检测到 ${result.signature}`
        : 'ClamAV 检测到恶意文件'
    );
  }
  throw mediaValidationError(
    'MEDIA_SCAN_UNAVAILABLE',
    'ClamAV 不可用或扫描失败'
  );
}

export type FfprobeResult = {
  hasVideoStream: boolean;
  durationSeconds: number;
  container: string;
  sourceWidth?: number | null;
  sourceHeight?: number | null;
  sourceFps?: number | null;
};

export type FfprobeInspector = {
  inspect(filePath: string): Promise<FfprobeResult>;
};

export function assertFfprobeVideo(result: FfprobeResult) {
  if (!result.hasVideoStream) {
    throw mediaValidationError(
      'MEDIA_VIDEO_STREAM_MISSING',
      '文件不包含视频流'
    );
  }
  if (!Number.isFinite(result.durationSeconds) || result.durationSeconds <= 0) {
    throw mediaValidationError('MEDIA_DURATION_INVALID', '视频时长无效');
  }
  if (!result.container.trim()) {
    throw mediaValidationError('MEDIA_CONTAINER_INVALID', '视频容器无效');
  }
}

export async function streamToTemporaryFile(
  body: ReadableStream<Uint8Array>,
  filePath: string,
  maxBytes: number
) {
  if (!Number.isInteger(maxBytes) || maxBytes < 0) {
    throw mediaValidationError('MEDIA_SIZE_INVALID', '媒体大小上限无效');
  }

  const handle = await open(filePath, 'w');
  const reader = body.getReader();
  let totalBytes = 0;
  let completed = false;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      totalBytes += chunk.value.byteLength;
      if (totalBytes > maxBytes) {
        throw mediaValidationError('MEDIA_SIZE_LIMIT', '上传媒体超过大小限制');
      }
      await handle.write(chunk.value);
    }
    completed = true;
    return totalBytes;
  } finally {
    reader.releaseLock();
    await handle.close();
    if (!completed) await rm(filePath, { force: true });
  }
}

export async function withTemporaryMediaFile<T>(
  createFile: () => Promise<string>,
  handler: (filePath: string) => Promise<T>
) {
  const filePath = await createFile();
  try {
    return await handler(filePath);
  } finally {
    await rm(filePath, { force: true });
  }
}
