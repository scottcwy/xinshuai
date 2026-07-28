import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('admin media playback renders an HLS-capable video player', async () => {
  const [source, packageJson] = await Promise.all([
    read('src/routes/admin/-media-playback-dialog.tsx'),
    read('package.json'),
  ]);
  const packageData = JSON.parse(packageJson) as {
    dependencies?: Record<string, string>;
  };

  assert.match(source, /function AdminHlsPlayer/);
  assert.match(source, /<video/);
  assert.match(source, /controls/);
  assert.match(source, /playsInline/);
  assert.match(source, /canPlayType\('application\/vnd\.apple\.mpegurl'\)/);
  assert.match(source, /import\('hls\.js'\)/);
  assert.match(source, /Hls\.isSupported\(\)/);
  assert.match(source, /destroy\(\)/);
  assert.match(source, /<AdminHlsPlayer[\s\S]*src=\{playbackUrl\}/);
  assert.ok(packageData.dependencies?.['hls.js']);
});

test('admin media playback prefers HLS.js before native HLS fallback', async () => {
  const source = await read('src/routes/admin/-media-playback-dialog.tsx');
  const hlsJsCheck = source.indexOf('Hls.isSupported()');
  const nativeHlsCheck = source.indexOf(
    "canPlayType('application/vnd.apple.mpegurl')"
  );

  assert.notEqual(hlsJsCheck, -1);
  assert.notEqual(nativeHlsCheck, -1);
  assert.ok(
    hlsJsCheck < nativeHlsCheck,
    'HLS.js must be preferred before the native HLS fallback'
  );
});
