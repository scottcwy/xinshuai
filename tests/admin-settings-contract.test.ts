import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('service settings page renders registry fields and custom configs', async () => {
  const [page, types] = await Promise.all([
    read('src/routes/admin/settings.tsx'),
    read('src/routes/admin/-settings-types.ts'),
  ]);

  assert.match(page, /\/api\/admin\/config/);
  assert.match(page, /\/api\/admin\/config\/custom/);
  assert.match(page, /AdminConfigSchema/);
  assert.match(page, /Tabs/);
  assert.match(page, /<Tabs\b[^>]*className="flex-col"[^>]*>/);
  assert.match(page, /Switch/);
  assert.match(page, /Textarea/);
  assert.match(page, /Select/);
  assert.match(page, /type=\{setting\.type === 'password'/);
  assert.match(page, /apiPost/);
  assert.match(page, /invalidateQueries/);
  assert.match(page, /AdminReadOnlyNotice/);
  assert.doesNotMatch(page, /AdminContractRoutePage/);
  assert.doesNotMatch(page, /@\/modules\//);

  assert.match(types, /AdminConfigSchema/);
  assert.match(types, /AdminSetting/);
  assert.match(types, /AdminCustomConfig/);
});
