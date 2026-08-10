import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

const read = (path) => readFile(new URL(path, root), 'utf8');

test('portfolio detail renders the video player in place of the cover when hasVideo', async () => {
  const page = await read('src/blocks/staraigc/portfolio-page.tsx');
  assert.match(page, /item\.hasVideo/);
  assert.match(page, /<PortfolioVideo caseId=\{item\.id\} \/>/);
  assert.doesNotMatch(page, /案例视频/);
});

test('public portfolio playback uses the frozen playback-token contract', async () => {
  const content = await read('src/lib/staraigc-public-content.ts');
  assert.match(content, /requestPublicPortfolioPlayback/);
  assert.match(content, /api\/public\/portfolio\/\$\{caseId\}\/playback-token/);
  assert.match(content, /PublicPortfolioPlayback/);
  assert.match(content, /manifestUrl/);
});

test('portfolio video player supports hls.js and native HLS with error states', async () => {
  const source = await read('src/components/staraigc/portfolio-video.tsx');
  assert.match(source, /import\('hls\.js'\)/);
  assert.match(source, /application\/vnd\.apple\.mpegurl/);
  assert.match(source, /MEDIA_NOT_READY/);
  assert.match(source, /role="alert"/);
  assert.match(source, /aria-label="案例视频播放器"/);
});

test('portfolio video player has dedicated styling', async () => {
  const styles = await read('src/styles/globals.css');
  assert.match(styles, /\.staraigc-detail-video\s*\{/);
  assert.match(styles, /\.staraigc-video-overlay/);
});

test('portfolio detail meta falls back to an em dash for empty client/lead', async () => {
  const page = await read('src/blocks/staraigc/portfolio-page.tsx');
  assert.match(page, /<dd>\{value \|\| '—'\}<\/dd>/);
});
