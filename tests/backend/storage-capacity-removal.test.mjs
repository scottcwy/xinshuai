import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('capacity snapshot is not exposed through the admin UI or API', async () => {
  await assert.rejects(access(new URL('src/routes/admin/storage.tsx', root)));
  await assert.rejects(
    access(new URL('src/routes/api/admin/storage/capacity.ts', root))
  );

  const [adminRoute, dashboard] = await Promise.all([
    read('src/routes/admin/route.tsx'),
    read('src/routes/admin/index.tsx'),
  ]);

  assert.doesNotMatch(adminRoute, /\/admin\/storage/);
  assert.doesNotMatch(dashboard, /\/api\/admin\/storage\/capacity/);
});

test('media uploads do not require a capacity snapshot', async () => {
  const uploadService = await read('src/modules/media/upload-service.ts');

  assert.doesNotMatch(uploadService, /assertVideoUploadCapacity/);
  assert.doesNotMatch(uploadService, /capacity-service/);
});
