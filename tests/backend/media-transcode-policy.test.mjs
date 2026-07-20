import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertSafeOutputPath,
  buildFfmpegArgs,
  buildHlsOutputPath,
  TRANSCODE_POLICY,
  validateTranscodeInput,
} from '../../src/modules/media/transcode.ts';

/* ------------------------------------------------------------------ */
/*  RED tests — confirm every requirement from MEDIA.md / API.md      */
/* ------------------------------------------------------------------ */

test('TRANSCODE_POLICY constants lock encoder, size, fps, bitrate, and segment target', () => {
  assert.equal(TRANSCODE_POLICY.videoCodec, 'libx264');
  assert.equal(TRANSCODE_POLICY.audioCodec, 'aac');
  assert.equal(TRANSCODE_POLICY.audioBitrate, '128k');
  assert.equal(typeof TRANSCODE_POLICY.maxWidth, 'number');
  assert.equal(typeof TRANSCODE_POLICY.maxHeight, 'number');
  assert.equal(TRANSCODE_POLICY.maxWidth, 1920);
  assert.equal(TRANSCODE_POLICY.maxHeight, 1080);
  assert.equal(TRANSCODE_POLICY.maxFps, 30);
  assert.equal(TRANSCODE_POLICY.segmentTargetSeconds, 6);
  assert.equal(TRANSCODE_POLICY.maxDurationSeconds, 86400);
  assert.equal(TRANSCODE_POLICY.minDurationSeconds, 1);
});

test('buildFfmpegArgs emits -c:v libx264 -c:a aac -b:a 128k', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  assert.ok(args.includes('-c:v'), 'should include video codec flag');
  assert.ok(args.includes('libx264'), 'should specify H.264');
  assert.ok(args.includes('-c:a'), 'should include audio codec flag');
  assert.ok(args.includes('aac'), 'should specify AAC');
  assert.ok(args.includes('-b:a'), 'should include audio bitrate flag');
  assert.ok(args.includes('128k'), 'should set 128kbps');
});

test('buildFfmpegArgs emits -hls_time ~6', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  const hlsTimeIdx = args.indexOf('-hls_time');
  assert.ok(hlsTimeIdx >= 0, 'should include -hls_time flag');
  assert.equal(args[hlsTimeIdx + 1], '6', 'should target 6-second segments');
});

test('buildFfmpegArgs emits -hls_list_size 0 (no segment list truncation)', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  const listSizeIdx = args.indexOf('-hls_list_size');
  assert.ok(listSizeIdx >= 0, 'should include -hls_list_size');
  assert.equal(args[listSizeIdx + 1], '0', 'should emit full segment list');
});

test('buildFfmpegArgs emits output as index.m3u8 inside outputDir', () => {
  const outputDir = '/tmp/output';
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir,
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  const lastArg = args[args.length - 1];
  assert.equal(
    lastArg,
    `${outputDir}/index.m3u8`,
    'output must be deterministic index.m3u8'
  );
});

test('buildFfmpegArgs emits segment filename pattern segment-%05d.ts', () => {
  const outputDir = '/tmp/output';
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir,
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  const segIdx = args.indexOf('-hls_segment_filename');
  assert.ok(segIdx >= 0, 'should include -hls_segment_filename');
  assert.equal(
    args[segIdx + 1],
    `${outputDir}/segment-%05d.ts`,
    'segment filename must be zero-padded 5-digit'
  );
});

test('buildFfmpegArgs uses fflags +faststart for MP4 optimization', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  assert.ok(
    args.includes('-movflags') && args.includes('+faststart'),
    'should optimize for streaming'
  );
});

test('buildFfmpegArgs caps resolution to 1920x1080 when source is larger', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 3840,
    sourceHeight: 2160,
    sourceFps: 30,
  });
  const vfIdx = args.indexOf('-vf');
  assert.ok(vfIdx >= 0, 'should include scale filter');
  const filter = args[vfIdx + 1];
  assert.match(filter, /scale=1920:1080/);
});

test('buildFfmpegArgs does NOT upscale when source is smaller than 1920x1080', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 640,
    sourceHeight: 360,
    sourceFps: 30,
  });
  // When source is already within bounds, filter should preserve dimensions
  const vfIdx = args.indexOf('-vf');
  assert.ok(vfIdx >= 0, 'should include scale filter');
  const filter = args[vfIdx + 1];
  // scale should be at most 1920:1080 but not force-upscale 640x360
  assert.match(filter, /scale=/);
  // min(640,1920)=640, min(360,1080)=360 — no upscale
  assert.match(filter, /640.*360/);
});

test('buildFfmpegArgs caps FPS to 30 when source has higher FPS', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 60,
  });
  const rIdx = args.indexOf('-r');
  assert.ok(rIdx >= 0, 'should include FPS flag');
  assert.equal(args[rIdx + 1], '30', 'should cap to 30fps');
});

test('buildFfmpegArgs preserves source FPS when <= 30', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 24,
  });
  const rIdx = args.indexOf('-r');
  assert.ok(rIdx >= 0, 'should include FPS flag');
  assert.equal(args[rIdx + 1], '24', 'should preserve source FPS');
});

test('buildFfmpegArgs emits single rendition — no master playlist', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  // Must NOT contain master playlist or variant stream flags
  assert.ok(
    !args.includes('-master_pl_name'),
    'should not emit master playlist'
  );
  assert.ok(
    !args.includes('-var_stream_map'),
    'should not emit variant stream map'
  );
});

test('buildHlsOutputPath returns deterministic directory from assetId', () => {
  const path = buildHlsOutputPath('/data/media', 'asset-42');
  assert.ok(path.endsWith('asset-42'), 'path should end with assetId');
  assert.ok(path.startsWith('/data/media'), 'path should start with work dir');
});

test('assertSafeOutputPath rejects relative paths', () => {
  assert.throws(
    () => assertSafeOutputPath('tmp/output', '/abs/workdir'),
    (error) => error.code === 'MEDIA_OUTPUT_PATH_INVALID'
  );
});

test('assertSafeOutputPath rejects paths with .. traversal', () => {
  assert.throws(
    () => assertSafeOutputPath('/data/media/../secret', '/data/media'),
    (error) => error.code === 'MEDIA_OUTPUT_PATH_INVALID'
  );
});

test('assertSafeOutputPath accepts valid absolute paths inside workdir', () => {
  assert.doesNotThrow(() =>
    assertSafeOutputPath('/data/media/asset-1', '/data/media')
  );
});

test('validateTranscodeInput rejects non-video kind', () => {
  assert.throws(
    () => validateTranscodeInput({ kind: 'image', durationSeconds: 60 }),
    (error) => error.code === 'MEDIA_KIND_INVALID'
  );
  assert.throws(
    () => validateTranscodeInput({ kind: 'attachment', durationSeconds: 60 }),
    (error) => error.code === 'MEDIA_KIND_INVALID'
  );
});

test('validateTranscodeInput accepts video kind', () => {
  assert.doesNotThrow(() =>
    validateTranscodeInput({
      kind: 'video',
      durationSeconds: 120,
      sourceWidth: 1920,
      sourceHeight: 1080,
      sourceFps: 30,
    })
  );
});

test('validateTranscodeInput rejects missing duration', () => {
  assert.throws(
    () => validateTranscodeInput({ kind: 'video' }),
    (error) => error.code === 'MEDIA_DURATION_INVALID'
  );
});

test('validateTranscodeInput rejects zero duration', () => {
  assert.throws(
    () => validateTranscodeInput({ kind: 'video', durationSeconds: 0 }),
    (error) => error.code === 'MEDIA_DURATION_INVALID'
  );
});

test('validateTranscodeInput rejects negative duration', () => {
  assert.throws(
    () => validateTranscodeInput({ kind: 'video', durationSeconds: -10 }),
    (error) => error.code === 'MEDIA_DURATION_INVALID'
  );
});

test('validateTranscodeInput rejects duration exceeding 24 hours', () => {
  assert.throws(
    () => validateTranscodeInput({ kind: 'video', durationSeconds: 86401 }),
    (error) => error.code === 'MEDIA_DURATION_INVALID'
  );
});

test('validateTranscodeInput accepts duration exactly at 24 hours', () => {
  assert.doesNotThrow(() =>
    validateTranscodeInput({ kind: 'video', durationSeconds: 86400 })
  );
});

test('validateTranscodeInput rejects non-integer sourceWidth', () => {
  assert.throws(
    () =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 120,
        sourceWidth: 1920.5,
        sourceHeight: 1080,
        sourceFps: 30,
      }),
    (error) => error.code === 'MEDIA_DIMENSION_INVALID'
  );
});

test('validateTranscodeInput rejects non-integer sourceHeight', () => {
  assert.throws(
    () =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 120,
        sourceWidth: 1920,
        sourceHeight: 1080.2,
        sourceFps: 30,
      }),
    (error) => error.code === 'MEDIA_DIMENSION_INVALID'
  );
});

test('validateTranscodeInput rejects zero width', () => {
  assert.throws(
    () =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 120,
        sourceWidth: 0,
        sourceHeight: 1080,
        sourceFps: 30,
      }),
    (error) => error.code === 'MEDIA_DIMENSION_INVALID'
  );
});

test('validateTranscodeInput rejects negative fps', () => {
  assert.throws(
    () =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 120,
        sourceWidth: 1920,
        sourceHeight: 1080,
        sourceFps: -1,
      }),
    (error) => error.code === 'MEDIA_FPS_INVALID'
  );
});

test('validateTranscodeInput rejects non-integer fps', () => {
  assert.throws(
    () =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 120,
        sourceWidth: 1920,
        sourceHeight: 1080,
        sourceFps: 23.976,
      }),
    (error) => error.code === 'MEDIA_FPS_INVALID'
  );
});

test('buildFfmpegArgs does not apply -r when sourceFps is nullish', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: null,
  });
  assert.ok(
    !args.includes('-r'),
    'should omit FPS flag when source FPS unknown'
  );
});

test('buildFfmpegArgs does not apply scale when dimensions are nullish', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: null,
    sourceHeight: null,
    sourceFps: 30,
  });
  assert.ok(
    !args.includes('-vf'),
    'should omit scale filter when dimensions unknown'
  );
});

test('buildFfmpegArgs works with only minimal required inputs', () => {
  // When no dimension/fps info, should still emit safe base args
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-2',
    sourceWidth: null,
    sourceHeight: null,
    sourceFps: null,
  });
  assert.ok(args.includes('libx264'));
  assert.ok(args.includes('aac'));
  assert.ok(args.includes('128k'));
  assert.ok(args.includes('-hls_time'));
  // output path is deterministic index.m3u8
  assert.equal(args[args.length - 1], '/tmp/output/index.m3u8');
});

test('buildFfmpegArgs emits hls_init_time for consistent initial segment', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  assert.ok(
    args.includes('-hls_init_time'),
    'should include initial segment time'
  );
});

test('buildFfmpegArgs emits pixel format yuv420p for compatibility', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  });
  assert.ok(args.includes('-pix_fmt'), 'should include pixel format');
  assert.ok(
    args.includes('yuv420p'),
    'should use yuv420p for wide compatibility'
  );
});
