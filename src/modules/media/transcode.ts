/** Pure V1 FFmpeg/HLS policy. It has no database, R2, or worker concerns. */

import { isAbsolute, join, relative, resolve } from 'node:path';

export const TRANSCODE_POLICY = {
  videoCodec: 'libx264' as const,
  audioCodec: 'aac' as const,
  audioBitrate: '128k' as const,
  maxWidth: 1920,
  maxHeight: 1080,
  maxFps: 30,
  segmentTargetSeconds: 6,
  minDurationSeconds: 1,
} as const;

export interface TranscodeInput {
  inputPath: string;
  outputDir: string;
  assetId: string;
  sourceWidth: number | null | undefined;
  sourceHeight: number | null | undefined;
  sourceFps: number | null | undefined;
}

export interface TranscodeValidationInput {
  kind: string;
  durationSeconds?: number | null;
  sourceWidth?: number | null;
  sourceHeight?: number | null;
  sourceFps?: number | null;
}

type TranscodePolicyError = Error & { code: string };

function transcodePolicyError(
  code: string,
  message: string
): TranscodePolicyError {
  const error = new Error(message) as TranscodePolicyError;
  error.code = code;
  return error;
}

/**
 * Validate that input metadata is suitable for video transcode.
 * Rejects non-video kinds and malformed FFprobe metadata. V1 does not invent
 * a maximum duration beyond the upload and infrastructure limits in API.md.
 */
export function validateTranscodeInput(input: TranscodeValidationInput): void {
  if (input.kind !== 'video') {
    throw transcodePolicyError('MEDIA_KIND_INVALID', '只能转码视频文件');
  }

  if (
    input.durationSeconds === undefined ||
    input.durationSeconds === null ||
    !Number.isFinite(input.durationSeconds) ||
    input.durationSeconds < TRANSCODE_POLICY.minDurationSeconds
  ) {
    throw transcodePolicyError(
      'MEDIA_DURATION_INVALID',
      `视频时长必须不小于 ${TRANSCODE_POLICY.minDurationSeconds} 秒`
    );
  }

  if (input.sourceWidth !== undefined && input.sourceWidth !== null) {
    if (!Number.isInteger(input.sourceWidth) || input.sourceWidth <= 0) {
      throw transcodePolicyError(
        'MEDIA_DIMENSION_INVALID',
        '视频宽度必须为正整数'
      );
    }
  }

  if (input.sourceHeight !== undefined && input.sourceHeight !== null) {
    if (!Number.isInteger(input.sourceHeight) || input.sourceHeight <= 0) {
      throw transcodePolicyError(
        'MEDIA_DIMENSION_INVALID',
        '视频高度必须为正整数'
      );
    }
  }

  if (input.sourceFps !== undefined && input.sourceFps !== null) {
    if (!Number.isFinite(input.sourceFps) || input.sourceFps <= 0) {
      throw transcodePolicyError('MEDIA_FPS_INVALID', '视频帧率必须为正整数');
    }
  }
}

/**
 * Build a deterministic FFmpeg argument array for single-rendition HLS.
 *
 * Output:
 *   {outputDir}/index.m3u8        — HLS playlist
 *   {outputDir}/segment-%05d.ts   — MPEG-TS segments
 *
 * Scale: force_original_aspect_ratio=decrease — never upscale or distort.
 * FPS:   -fpsmax 30 — caps high frame rates without increasing low ones.
 * Audio: AAC 128kbps.
 * Encoder: libx264 with yuv420p pixel format for wide compatibility.
 * HLS:    ~6s VOD segments with a complete playlist.
 */
export function buildFfmpegArgs(input: TranscodeInput): string[] {
  const args: string[] = [
    '-i',
    input.inputPath,

    '-c:v',
    TRANSCODE_POLICY.videoCodec,
    '-c:a',
    TRANSCODE_POLICY.audioCodec,
    '-b:a',
    TRANSCODE_POLICY.audioBitrate,

    '-pix_fmt',
    'yuv420p',

    '-movflags',
    '+faststart',
  ];

  args.push(
    '-vf',
    `scale=w='min(${TRANSCODE_POLICY.maxWidth},iw)':h='min(${TRANSCODE_POLICY.maxHeight},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,
    '-fpsmax',
    String(TRANSCODE_POLICY.maxFps)
  );

  // HLS output
  const segmentTarget = TRANSCODE_POLICY.segmentTargetSeconds;
  args.push(
    '-hls_time',
    String(segmentTarget),
    '-hls_playlist_type',
    'vod',
    '-hls_list_size',
    '0',
    '-hls_segment_filename',
    `${input.outputDir}/segment-%05d.ts`,
    `${input.outputDir}/index.m3u8`
  );

  return args;
}

/**
 * Build a deterministic HLS output directory path from a workspace root
 * and assetId. Used so that retries always produce output in the same place.
 */
export function buildHlsOutputPath(workDir: string, assetId: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(assetId)) {
    throw transcodePolicyError('MEDIA_OUTPUT_PATH_INVALID', '媒体资产 ID 无效');
  }
  const root = resolve(workDir);
  const output = join(root, assetId);
  assertSafeOutputPath(output, root);
  return output;
}

/**
 * Assert that a given filesystem path is a safe, absolute path within
 * the allowed work directory root. Rejects relative paths and traversal.
 */
export function assertSafeOutputPath(
  outputPath: string,
  allowedRoot: string
): void {
  if (!outputPath.startsWith('/')) {
    throw transcodePolicyError(
      'MEDIA_OUTPUT_PATH_INVALID',
      '输出路径必须是绝对路径'
    );
  }

  const normalized = resolve(outputPath);
  const rootNorm = resolve(allowedRoot);
  const relativePath = relative(rootNorm, normalized);
  if (
    relativePath.startsWith('..') ||
    relativePath === '..' ||
    isAbsolute(relativePath)
  ) {
    throw transcodePolicyError(
      'MEDIA_OUTPUT_PATH_INVALID',
      '输出路径必须在允许的工作目录内'
    );
  }

  if (outputPath.split('/').some((segment) => segment === '..')) {
    throw transcodePolicyError(
      'MEDIA_OUTPUT_PATH_INVALID',
      '输出路径不允许包含路径穿越'
    );
  }
}
