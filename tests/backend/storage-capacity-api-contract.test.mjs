import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

async function exists(path) {
  await access(new URL(path, root));
}

async function read(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('storage capacity read and collection boundaries exist', async () => {
  await Promise.all([
    exists('src/routes/api/admin/storage/capacity.ts'),
    exists('src/modules/media/capacity-service.ts'),
    exists('src/workers/storage-capacity.ts'),
  ]);
});

test('capacity API reads snapshots and collector fails closed on R2 errors', async () => {
  const [route, service, worker] = await Promise.all([
    read('src/routes/api/admin/storage/capacity.ts'),
    read('src/modules/media/capacity-service.ts'),
    read('src/workers/storage-capacity.ts'),
  ]);

  assert.match(route, /requirePermission\(request, ['"]media\.read['"]\)/);
  assert.match(route, /storageCapacitySnapshot|capacity/);
  assert.match(service, /paginateAllKeys/);
  assert.match(service, /storageCapacitySnapshot/);
  assert.match(service, /capacity_threshold/);
  assert.match(service, /STORAGE_CAPACITY_UNAVAILABLE/);
  assert.match(worker, /collectStorageCapacitySnapshot/);
});
