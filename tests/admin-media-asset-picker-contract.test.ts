import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('media asset picker uses the frozen ready image/video list filters', async () => {
  const source = await read('src/routes/admin/-media-asset-picker.tsx');

  assert.match(source, /\/api\/admin\/media-assets/);
  assert.match(source, /kind\?: 'image' \| 'video'/);
  assert.match(source, /params\.set\('kind', kind\)/);
  assert.match(source, /params\.set\('status', 'ready'\)/);
  assert.match(source, /admin-media-asset-picker-selected/);
  assert.match(
    source,
    /\/api\/admin\/media-assets\/\$\{encodeURIComponent\(value!\)\}/
  );
  assert.match(source, /enabled: open && Boolean\(value\)/);
  assert.match(source, /status === 'ready'/);
  assert.match(source, /queryKey: \['admin-media-assets-picker', kind, page\]/);
  assert.match(source, /AdminErrorState/);
  assert.match(source, /AdminEmptyState/);
  assert.doesNotMatch(source, /api(Post|Put|Patch|Delete)\(/);
  assert.doesNotMatch(source, /fixture|mock|faker/i);
});

test('media asset picker is controlled and supports clearing a selection', async () => {
  const source = await read('src/routes/admin/-media-asset-picker.tsx');
  const detail = await read('src/routes/admin/courses/$courseId.tsx');
  const lessons = await read('src/routes/admin/courses/-lessons-section.tsx');

  assert.match(source, /value: string \| null/);
  assert.match(source, /onChange: \(assetId: string \| null\)/);
  assert.match(source, /onChange\(null\)/);
  assert.match(source, /aria-label=\{`清除已选\$\{assetLabel\}资产`\}/);
  assert.match(lessons, /<MediaAssetPicker/);
  assert.match(lessons, /value=\{field\.state\.value \|\| null\}/);
  assert.doesNotMatch(lessons, /媒体上传尚未接入/);
  assert.doesNotMatch(detail, /媒体上传尚未接入/);
});

test('all supported asset references use the shared picker', async () => {
  const sources = await Promise.all([
    read('src/routes/admin/courses/index.tsx'),
    read('src/routes/admin/courses/-course-info-section.tsx'),
    read('src/routes/admin/courses/-lessons-section.tsx'),
    read('src/routes/admin/-cases-form-fields.tsx'),
    read('src/routes/admin/-team-form-fields.tsx'),
    read('src/routes/admin/brand.tsx'),
    read('src/routes/admin/social-links.tsx'),
    read('src/routes/admin/-site-content-editor.tsx'),
  ]);

  for (const source of sources)
    assert.match(source, /MediaAsset(Field|Control|Picker)/);
  assert.match(sources[0], /kind="image"/);
  assert.match(sources[1], /kind="image"/);
  assert.match(sources[3], /kind="image"/);
  assert.match(sources[3], /kind="video"/);
  assert.match(sources[4], /kind="image"/);
  assert.match(sources[5], /kind="image"/);
  assert.match(sources[6], /kind="image"/);
  assert.match(sources[7], /MediaAssetControl/);
});
