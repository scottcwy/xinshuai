import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertSafeOutputPath,
  buildFfmpegArgs,
  buildHlsOutputPath,
  TRANSCODE_POLICY,
  validateTranscodeInput,
} from '../../src/modules/media/transcode.ts';

function argsFor(metadata = {}) {
  return buildFfmpegArgs({
    inputPath: '/tmp/input.mp4',
    outputDir: '/tmp/output',
    assetId: 'asset-1',
    sourceWidth: null,
    sourceHeight: null,
    sourceFps: null,
    ...metadata,
  });
}

test('transcode policy fixes the frozen single-rendition output settings', () => {
  assert.deepEqual(TRANSCODE_POLICY, {
    videoCodec: 'libx264',
    audioCodec: 'aac',
    audioBitrate: '128k',
    maxWidth: 1920,
    maxHeight: 1080,
    maxFps: 30,
    segmentTargetSeconds: 6,
    minDurationSeconds: 1,
  });
  const args = argsFor();
  assert.deepEqual(args.slice(0, 9), [
    '-i',
    '/tmp/input.mp4',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-pix_fmt',
  ]);
  assert.equal(args[args.indexOf('-fpsmax') + 1], '30');
  assert.equal(args[args.indexOf('-hls_time') + 1], '6');
  assert.equal(args[args.indexOf('-hls_playlist_type') + 1], 'vod');
  assert.equal(args.at(-1), '/tmp/output/index.m3u8');
  assert.ok(!args.includes('-master_pl_name'));
  assert.ok(!args.includes('-var_stream_map'));
});

test('transcode scale preserves aspect ratio and never upscales', () => {
  const args = argsFor({
    sourceWidth: 3840,
    sourceHeight: 2160,
    sourceFps: 29.97,
  });
  const filter = args[args.indexOf('-vf') + 1];
  assert.match(filter, /min\(1920,iw\)/);
  assert.match(filter, /min\(1080,ih\)/);
  assert.match(filter, /force_original_aspect_ratio=decrease/);
  assert.equal(args[args.indexOf('-fpsmax') + 1], '30');
});

test('transcode input accepts rational frame rates and rejects invalid metadata', () => {
  assert.doesNotThrow(() =>
    validateTranscodeInput({
      kind: 'video',
      durationSeconds: 120,
      sourceWidth: 1920,
      sourceHeight: 1080,
      sourceFps: 23.976,
    })
  );
  assert.throws(
    () => validateTranscodeInput({ kind: 'image', durationSeconds: 1 }),
    (error) => error.code === 'MEDIA_KIND_INVALID'
  );
  assert.throws(
    () => validateTranscodeInput({ kind: 'video', durationSeconds: 0 }),
    (error) => error.code === 'MEDIA_DURATION_INVALID'
  );
  assert.throws(
    () =>
      validateTranscodeInput({
        kind: 'video',
        durationSeconds: 1,
        sourceWidth: 0,
      }),
    (error) => error.code === 'MEDIA_DIMENSION_INVALID'
  );
});

test('transcode output paths are deterministic and traversal-safe', () => {
  assert.equal(
    buildHlsOutputPath('/data/media', 'asset-42'),
    '/data/media/asset-42'
  );
  assert.doesNotThrow(() =>
    assertSafeOutputPath('/data/media/asset-1', '/data/media')
  );
  assert.throws(
    () => assertSafeOutputPath('../tmp/output', '/data/media'),
    (error) => error.code === 'MEDIA_OUTPUT_PATH_INVALID'
  );
  assert.throws(
    () => buildHlsOutputPath('/data/media', '../asset'),
    (error) => error.code === 'MEDIA_OUTPUT_PATH_INVALID'
  );
});
