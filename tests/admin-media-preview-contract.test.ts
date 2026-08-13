import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('admin media list renders a 48px thumbnail only for public images', async () => {
  const source = await read('src/routes/admin/media.tsx');

  assert.match(source, /asset\.kind === 'image' && asset\.publicUrl/);
  assert.match(source, /h-12 w-12 rounded border object-cover/);
  assert.match(source, /loading="lazy"/);
});

test('admin media detail renders a preview only for public images below the title row', async () => {
  const source = await read('src/routes/admin/-media-detail-dialog.tsx');

  assert.match(
    source,
    /detailQuery\.data\.kind === 'image' &&\s*detailQuery\.data\.publicUrl/
  );
  assert.match(source, /max-h-40 w-full rounded border object-contain/);
});
