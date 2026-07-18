import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

async function exists(relativePath) {
  await fs.access(path.join(root, relativePath));
}

test('operations slice exposes auditable logs, alerts, and filtered CSV export', async () => {
  const api = await read('docs/backend/API.md');
  const model = await read('docs/backend/DATA_MODEL.md');
  const response = await read('src/lib/resp.ts');
  const auditService = await read('src/modules/audit/service.ts');
  const alertService = await read('src/modules/alerts/service.ts');

  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /export const systemAlert = table\(/);
    assert.match(schema, /'system_alert'/);
    assert.match(schema, /detectedAt/);
    assert.match(schema, /resolvedBy/);
    assert.match(schema, /resolvedAt/);
    assert.match(schema, /idx_system_alert_status_detected/);
  }

  await exists('src/routes/api/admin/audit-logs.ts');
  await exists('src/routes/api/admin/alerts.ts');
  await exists('src/routes/api/admin/alerts/$alertId/resolve.ts');
  await exists('src/routes/api/admin/exports/audit-logs[.]csv.ts');

  assert.match(auditService, /listAuditLogs/);
  assert.match(auditService, /exportAuditLogsCsv/);
  assert.match(auditService, /writeAuditLogInTransaction/);
  assert.match(auditService, /formula|escapeCsv|csv/i);
  assert.match(alertService, /listSystemAlerts/);
  assert.match(alertService, /resolveSystemAlert/);
  assert.match(alertService, /writeAuditLogInTransaction/);
  assert.match(alertService, /\.for\('update'\)/);

  assert.match(response, /ALERT_STATE_CONFLICT/);
  assert.match(response, /ALERT_INVALID/);

  assert.match(api, /GET \/api\/admin\/audit-logs/);
  assert.match(api, /GET \/api\/admin\/alerts/);
  assert.match(api, /POST \/api\/admin\/alerts\/:alertId\/resolve/);
  assert.match(api, /GET \/api\/admin\/exports\/audit-logs\.csv/);
  assert.match(api, /status.*open.*resolved/s);
  assert.match(api, /limit.*10000|10000.*limit/s);
  assert.match(api, /text\/csv/);
  assert.match(model, /export.*audit|system_alert|告警/s);
});
