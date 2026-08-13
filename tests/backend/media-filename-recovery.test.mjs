import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { decodeMultipartFilename } from '../../src/modules/media/multipart.ts';

// §1 四个示例：乱码串必须程序化构造（UTF-8 字节按 latin1 解码），禁止抄人类可读字面量。
const garbledSamples = [
  '截屏2026-08-13 21.03.05.png',
  '中海油16：9横屏海报.png',
  '风过金陵横屏.png',
  '一方戏台16:9.png',
].map((name) => ({
  name,
  garbled: Buffer.from(name, 'utf8').toString('latin1'),
}));

test('decodeMultipartFilename restores the four frozen garbled samples', () => {
  for (const { name, garbled } of garbledSamples) {
    assert.equal(decodeMultipartFilename(garbled), name);
  }
});

test('decodeMultipartFilename leaves normal UTF-8 Chinese unchanged', () => {
  assert.equal(decodeMultipartFilename('首页封面'), '首页封面');
  assert.equal(decodeMultipartFilename('课程视频'), '课程视频');
});

test('decodeMultipartFilename leaves ASCII filenames unchanged', () => {
  assert.equal(decodeMultipartFilename('cover.png'), 'cover.png');
  assert.equal(decodeMultipartFilename('lesson.mp4'), 'lesson.mp4');
});

test('decodeMultipartFilename keeps invalid UTF-8 bytes as-is', () => {
  // 单字节 0xE9 单独出现：UTF-8 fatal 解码抛错，保持原值。
  const invalid = Buffer.from([0xe9]).toString('latin1');
  assert.equal(decodeMultipartFilename(invalid), invalid);
});

test('fix script reuses decodeMultipartFilename and uses native SQL only', async () => {
  const source = await readFile(
    new URL('../../scripts/fix-media-filename-encoding.ts', import.meta.url),
    'utf8'
  );

  assert.match(source, /decodeMultipartFilename/);
  assert.match(
    source,
    /import \{[^}]*decodeMultipartFilename[^}]*\} from ['"]\.\.\/src\/modules\/media\/multipart['"]/
  );
  assert.match(
    source,
    /SELECT id, original_name, title FROM media_asset WHERE deleted_at IS NULL/
  );
  assert.match(
    source,
    /UPDATE media_asset SET (original_name|title) = \$\{change\.after\} WHERE id = \$\{change\.id\} AND deleted_at IS NULL/
  );
  assert.doesNotMatch(source, /\.update\(/);
});
