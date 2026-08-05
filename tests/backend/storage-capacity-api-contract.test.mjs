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

test('storage capacity collection remains an internal operations boundary', async () => {
  await Promise.all([
    exists('src/modules/media/capacity-service.ts'),
    exists('src/workers/storage-capacity.ts'),
  ]);
  await assert.rejects(
    access(new URL('src/routes/api/admin/storage/capacity.ts', root))
  );
});

test('admin operations monitoring reads the latest capacity snapshot read-only', async () => {
  await Promise.all([
    exists('src/routes/api/admin/operations/status.ts'),
    exists('src/routes/api/admin/operations/media.ts'),
  ]);
  const service = await read('src/modules/operations/monitoring-service.ts');
  assert.match(service, /storageCapacitySnapshot/);
  assert.match(service, /STORAGE_CAPACITY_STALE_AFTER_MS/);
  assert.match(service, /storage_capacity_snapshot/);
  assert.doesNotMatch(service, /collectStorageCapacitySnapshot/);
});

test('capacity collector persists snapshots and reports collection failures', async () => {
  const [service, worker] = await Promise.all([
    read('src/modules/media/capacity-service.ts'),
    read('src/workers/storage-capacity.ts'),
  ]);

  assert.match(service, /paginateAllKeys/);
  assert.match(service, /storageCapacitySnapshot/);
  assert.match(service, /capacity_threshold/);
  assert.match(service, /STORAGE_CAPACITY_UNAVAILABLE/);
  assert.match(worker, /collectStorageCapacitySnapshot/);
});

test('capacity section exposes remaining fields and degrades to null without snapshot', async () => {
  const service = await read('src/modules/operations/monitoring-service.ts');
  const types = await read('src/routes/admin/-operations-types.ts');

  // 有快照：remaining = 预算 - 已用
  assert.match(service, /remainingBytes/);
  assert.match(service, /remainingRatio/);
  assert.match(service, /CAPACITY_LIMITS\.totalBudgetBytes - totalBytes/);
  assert.match(service, /1 - totalBytes \/ CAPACITY_LIMITS\.totalBudgetBytes/);

  // 无快照：返回 null 不报错（reason 保留）
  assert.match(service, /remainingBytes: null/);
  assert.match(service, /remainingRatio: null/);

  // 契约类型同步
  assert.match(types, /remainingBytes\?: number \| null/);
  assert.match(types, /remainingRatio\?: number \| null/);
});
