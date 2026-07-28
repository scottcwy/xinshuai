import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('admin config exposes only the fixed registry and audits writes atomically', async () => {
  const [service, fixedRoute, customRoute, api] = await Promise.all([
    read('src/modules/config/service.ts'),
    read('src/routes/api/admin/config.ts'),
    read('src/routes/api/admin/config/custom.ts'),
    read('docs/backend/API.md'),
  ]);

  assert.match(service, /getAdminConfigSchema/);
  assert.match(service, /getSettingTabs/);
  assert.match(service, /getSettingGroups/);
  assert.match(service, /fixedConfigKeys/);
  assert.match(service, /Unknown fixed config key|固定配置键/);
  assert.match(service, /writeAuditLogInTransaction\(tx/);
  assert.match(service, /config\.fixed_updated/);
  assert.match(service, /config\.custom_replaced/);
  assert.match(service, /changedKeys/);
  assert.match(service, /secretKeys/);
  assert.match(service, /db\(\)\.transaction/);
  assert.match(service, /cachedConfigs = null/);

  for (const route of [fixedRoute, customRoute]) {
    assert.match(route, /const current = await requireAdminPermission/);
    assert.match(route, /requestAuditContext\(request\)/);
    assert.match(route, /actorId: current\.user\.id/);
    assert.match(route, /requireSafeMutationOrigin/);
  }
  assert.match(fixedRoute, /getAdminConfigSchema/);

  assert.match(api, /GET \/api\/admin\/config/);
  assert.match(api, /POST \/api\/admin\/config/);
  assert.match(api, /config\.fixed_updated/);
  assert.match(api, /config\.custom_replaced/);
  assert.match(api, /敏感值.*审计|审计.*敏感值/s);
});
