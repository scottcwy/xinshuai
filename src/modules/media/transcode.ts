/**
 * V1 FFmpeg / HLS transcode policy module.
 *
 * Pure functions — no database, no R2, no worker lease logic.
 * Contract: MEDIA.md "简单 HLS" section + API.md media playback specs.
 *
 * - H.264 + AAC, single rendition, no master playlist
 * - Max 1920×1080, no upscaling
 * - Max 30 fps, AAC 128kbps
 * - HLS segment target ~6 seconds
 * - Deterministic output path from assetId
 */

export const TRANSCODE_POLICY = {
  videoCodec: 'libx264' as const,
  audioCodec: 'aac' as const,
  audioBitrate: '128k' as const,
  maxWidth: 1920,
  maxHeight: 1080,
  maxFps: 30,
  segmentTargetSeconds: 6,
  maxDurationSeconds: 86400,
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
 * Rejects non-video kinds, invalid durations, and non-integer dimensions/fps.
 */
export function validateTranscodeInput(input: TranscodeValidationInput): void {
  if (input.kind !== 'video') {
    throw transcodePolicyError('MEDIA_KIND_INVALID', '只能转码视频文件');
  }

  if (
    input.durationSeconds === undefined ||
    input.durationSeconds === null ||
    !Number.isFinite(input.durationSeconds) ||
    input.durationSeconds < TRANSCODE_POLICY.minDurationSeconds ||
    input.durationSeconds > TRANSCODE_POLICY.maxDurationSeconds
  ) {
    throw transcodePolicyError(
      'MEDIA_DURATION_INVALID',
      `视频时长必须为 ${TRANSCODE_POLICY.minDurationSeconds}..${TRANSCODE_POLICY.maxDurationSeconds} 秒`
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
    if (!Number.isInteger(input.sourceFps) || input.sourceFps <= 0) {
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
 * Scale: min(sourceW, 1920) : min(sourceH, 1080) — never upscale.
 * FPS:   min(sourceFps, 30) — never increase framerate.
 * Audio: AAC 128kbps.
 * Encoder: libx264 with yuv420p pixel format for wide compatibility.
 * HLS:    ~6s segments, hls_init_time 6 for consistent initial segment.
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

  // Scale filter: never upscale beyond source dimensions
  if (
    input.sourceWidth != null &&
    input.sourceHeight != null &&
    Number.isInteger(input.sourceWidth) &&
    Number.isInteger(input.sourceHeight) &&
    input.sourceWidth > 0 &&
    input.sourceHeight > 0
  ) {
    const targetW = Math.min(input.sourceWidth, TRANSCODE_POLICY.maxWidth);
    const targetH = Math.min(input.sourceHeight, TRANSCODE_POLICY.maxHeight);
    args.push('-vf', `scale=${targetW}:${targetH}`);
  }

  // FPS cap: never increase framerate
  if (
    input.sourceFps != null &&
    Number.isInteger(input.sourceFps) &&
    input.sourceFps > 0
  ) {
    const targetFps = Math.min(input.sourceFps, TRANSCODE_POLICY.maxFps);
    args.push('-r', String(targetFps));
  }

  // HLS output
  const segmentTarget = TRANSCODE_POLICY.segmentTargetSeconds;
  args.push(
    '-hls_time',
    String(segmentTarget),
    '-hls_init_time',
    String(segmentTarget),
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
  return `${workDir.replace(/\/+$/, '')}/${assetId}`;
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

  const normalized = outputPath.replace(/\/+$/, '');
  const rootNorm = allowedRoot.replace(/\/+$/, '');

  if (!normalized.startsWith(rootNorm + '/') && normalized !== rootNorm) {
    throw transcodePolicyError(
      'MEDIA_OUTPUT_PATH_INVALID',
      '输出路径必须在允许的工作目录内'
    );
  }

  if (outputPath.includes('..')) {
    throw transcodePolicyError(
      'MEDIA_OUTPUT_PATH_INVALID',
      '输出路径不允许包含路径穿越'
    );
  }
}
