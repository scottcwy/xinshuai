import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { isMediaTempDirectoryWritable } from '../../src/modules/media/temp-storage.ts';

test('reports a missing media temp directory as unavailable', async () => {
  const path = join(
    tmpdir(),
    `staraigc-missing-media-temp-${Date.now()}-${Math.random()}`
  );
  assert.equal(await isMediaTempDirectoryWritable(path), false);
});

test('reports a writable media temp directory as available', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'staraigc-media-temp-'));
  try {
    assert.equal(await isMediaTempDirectoryWritable(directory), true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('reports a media temp directory without write permission as unavailable', async (t) => {
  if (process.getuid?.() === 0) {
    t.skip('root can write to mode-restricted directories');
    return;
  }

  const directory = await mkdtemp(join(tmpdir(), 'staraigc-media-temp-'));
  try {
    await chmod(directory, 0o500);
    assert.equal(await isMediaTempDirectoryWritable(directory), false);
  } finally {
    await chmod(directory, 0o700).catch(() => undefined);
    await rm(directory, { recursive: true, force: true });
  }
});
