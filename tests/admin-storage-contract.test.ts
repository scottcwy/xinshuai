import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('storage page consumes the frozen capacity endpoint and fields', async () => {
  const source = await read('src/routes/admin/storage.tsx');

  assert.match(source, /apiGet<StorageCapacity(?: \| null)?>/);
  assert.match(source, /\/api\/admin\/storage\/capacity/);
  for (const field of [
    'publicAssetsBytes',
    'courseMediaBytes',
    'attachmentsBytes',
    'backupsBytes',
    'totalBytes',
    'budgetBytes',
    'warningThresholdBytes',
    'videoBlockThresholdBytes',
    'videoUploadsBlocked',
    'collectedAt',
    'stale',
  ]) {
    assert.match(source, new RegExp(field));
  }
});

test('storage page uses shared loading, error, empty and retry states', async () => {
  const source = await read('src/routes/admin/storage.tsx');

  assert.match(source, /AdminLoadingState/);
  assert.match(source, /AdminErrorState/);
  assert.match(source, /AdminEmptyState/);
  assert.match(source, /onRetry=\{\(\) => capacityQuery\.refetch\(\)\}/);
  assert.match(source, /disabled=\{capacityQuery\.isFetching\}/);
  assert.doesNotMatch(source, /AdminContractRoutePage/);
  assert.doesNotMatch(source, /api(Post|Put|Patch|Delete)\(/);
});

test('storage page renders threshold, stale and blocked-upload states', async () => {
  const source = await read('src/routes/admin/storage.tsx');

  assert.match(source, /warningThresholdBytes/);
  assert.match(source, /videoBlockThresholdBytes/);
  assert.match(source, /videoUploadsBlocked/);
  assert.match(source, /capacity\.stale/);
  assert.match(source, /数据更新时间超过 60 分钟，请刷新后确认/);
  assert.match(source, /视频上传暂停阈值/);
  assert.match(source, /视频上传已暂停/);
  assert.match(source, /公开资源/);
  assert.match(source, /课程媒体/);
  assert.match(source, /附件/);
  assert.match(source, /备份/);
});
