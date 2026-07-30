import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { writeAwsCliConfig } from '../../scripts/backup-postgres.mjs';

test('writes virtual-hosted AWS CLI config for Tencent COS', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'backup-aws-config-'));

  try {
    const configPath = await writeAwsCliConfig({
      backupDir: directory,
      endpoint: 'https://cos.ap-nanjing.myqcloud.com',
      region: 'ap-nanjing',
    });

    assert.equal(configPath, path.join(directory, '.aws-cos-config'));
    assert.equal(
      await readFile(configPath, 'utf8'),
      '[default]\nregion = ap-nanjing\ns3 =\n    addressing_style = virtual\n'
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
