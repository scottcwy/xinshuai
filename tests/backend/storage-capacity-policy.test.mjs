import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import {
  CAPACITY_LIMITS,
  evaluateBucketCapacity,
} from '../../src/modules/media/capacity.ts';

const root = path.resolve(import.meta.dirname, '../..');

test('capacity policy warns at 80 percent without blocking video uploads', () => {
  const result = evaluateBucketCapacity({
    publicAssetsBytes: CAPACITY_LIMITS.totalBudgetBytes / 10,
    privateBusinessBytes: (CAPACITY_LIMITS.totalBudgetBytes * 7) / 10,
    backupBytes: 0,
  });

  assert.equal(result.totalRatio, 0.8);
  assert.equal(result.status, 'warning');
  assert.equal(result.blockVideoUploads, false);
  assert.equal(result.backupsAllowed, true);
});

test('capacity policy blocks video uploads at 90 percent while preserving backups', () => {
  const result = evaluateBucketCapacity({
    publicAssetsBytes: CAPACITY_LIMITS.totalBudgetBytes / 10,
    privateBusinessBytes: (CAPACITY_LIMITS.totalBudgetBytes * 8) / 10,
    backupBytes: 0,
  });

  assert.equal(result.totalRatio, 0.9);
  assert.equal(result.status, 'video-upload-blocked');
  assert.equal(result.blockVideoUploads, true);
  assert.equal(result.backupsAllowed, true);
});

test('capacity policy rejects negative or fractional byte counts', () => {
  assert.throws(
    () =>
      evaluateBucketCapacity({
        publicAssetsBytes: -1,
        privateBusinessBytes: 0,
        backupBytes: 0,
      }),
    (error) => error?.code === 'CAPACITY_INVALID'
  );
  assert.throws(
    () =>
      evaluateBucketCapacity({
        publicAssetsBytes: 0.5,
        privateBusinessBytes: 0,
        backupBytes: 0,
      }),
    (error) => error?.code === 'CAPACITY_INVALID'
  );
});

test('capacity budget is 500 GB total with 400 GB business and 100 GB backup reserve', () => {
  assert.equal(CAPACITY_LIMITS.totalBudgetBytes, 500 * 1024 ** 3);
  assert.equal(CAPACITY_LIMITS.businessBudgetBytes, 400 * 1024 ** 3);
  assert.equal(CAPACITY_LIMITS.backupReserveBytes, 100 * 1024 ** 3);
});

test('capacity snapshot collection remains internal operations tooling', async () => {
  const media = await fs.readFile(
    path.join(root, 'docs/backend/MEDIA.md'),
    'utf8'
  );
  const api = await fs.readFile(path.join(root, 'docs/backend/API.md'), 'utf8');
  const roadmap = await fs.readFile(
    path.join(root, 'docs/backend/ROADMAP.md'),
    'utf8'
  );

  assert.match(media, /80%.*告警.*90%.*严重告警/s);
  assert.match(media, /evaluateBucketCapacity/);
  assert.doesNotMatch(api, /GET \/api\/admin\/storage\/capacity/);
  assert.match(api, /GET \/api\/admin\/operations\/status/);
  assert.match(api, /storage_capacity_snapshot/);
  assert.match(api, /30 分钟.*ListObjectsV2/s);
  assert.match(roadmap, /容量阈值策略.*IMPLEMENTED/s);
  assert.match(roadmap, /内部运维命令/);
});
