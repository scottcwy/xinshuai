import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

async function read(rel) {
  return readFile(new URL(rel, root), 'utf8');
}

test('capacity snapshot includes the assignment-media prefix in course media bytes', async () => {
  const service = await read('src/modules/media/capacity-service.ts');

  // 作业域媒体源对象（assignment-media/{actorId}/{assetId}/original.*）必须被采集，
  // 并与 media/ 前缀的 HLS 一起计入课程媒体容量。
  assert.match(
    service,
    /listCapacityObjects\('private-business', 'assignment-media\/'\)/
  );
  assert.match(
    service,
    /Number\(courseMedia\.totalBytes\) \+ Number\(assignmentMedia\.totalBytes\)/
  );
});

test('capacity docs list assignment-media among collected prefixes', async () => {
  const [media, api] = await Promise.all([
    read('docs/backend/MEDIA.md'),
    read('docs/backend/API.md'),
  ]);
  assert.match(media, /assignment-media/);
  assert.match(api, /assignment-media/);
});
