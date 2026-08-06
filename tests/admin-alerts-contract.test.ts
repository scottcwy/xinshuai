import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('alerts page consumes the frozen list and resolve endpoints', async () => {
  const alerts = await read('src/routes/admin/alerts.tsx');

  assert.match(alerts, /apiGet<PageResult<Alert>>/);
  assert.match(alerts, /\/api\/admin\/alerts/);
  assert.match(alerts, /apiPost\(/);
  assert.match(alerts, /\/api\/admin\/alerts\/\$\{/);
  assert.match(alerts, /status/);
  assert.match(alerts, /severity/);
  assert.match(alerts, /type/);
  assert.match(alerts, /detectedAt/);
  assert.match(alerts, /resolvedBy/);
  assert.match(alerts, /resolvedAt/);
  assert.match(alerts, /queryClient\.invalidateQueries/);
  assert.doesNotMatch(alerts, /AdminContractRoutePage/);
});

test('alert resolution keeps shared failure states and explicit impact confirmation', async () => {
  const alerts = await read('src/routes/admin/alerts.tsx');

  assert.match(alerts, /AdminErrorState/);
  assert.match(alerts, /发生冲突|冲突/);
  assert.match(alerts, /将告警标记为已解决/);
  assert.match(alerts, /Dialog/);
  assert.match(
    alerts,
    /resolveMutation\.error && \([\s\S]*?compact[\s\S]*?\)\s*\}\s*\{?\s*resolvingAlert/
  );
  assert.match(alerts, /disabled=.*isPending|isPending.*disabled/);
  assert.match(
    alerts,
    /onClick=\{\(\) => \{\s*resolveMutation\.reset\(\);\s*setResolvingAlert\(null\);\s*\}\}/
  );
});

test('alert resolution renders an action failure state and validates date ranges', async () => {
  const alerts = await read('src/routes/admin/alerts.tsx');
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(alerts, /<AdminErrorState[\s\S]*title="操作失败"/);
  assert.match(alerts, /validateDateRange/);
  assert.match(alerts, /role="alert"/);
  assert.match(state, /title\?: string/);
});

test('alerts expose the complete frozen alert type allowlist', async () => {
  const source = await read('src/routes/admin/alerts.tsx');

  assert.match(source, /inquiry_notification_failure/);
  assert.match(source, /留言通知未送达/);
});

test('alert filters and summaries render user-facing copy only', async () => {
  const [alerts, operations] = await Promise.all([
    read('src/routes/admin/alerts.tsx'),
    read('src/routes/admin/operations/index.tsx'),
  ]);

  for (const expression of [
    'statusFilterLabel(draftFilters.status)',
    'severityFilterLabel(draftFilters.severity)',
    'typeFilterLabel(draftFilters.type)',
    'adminAlertSummary(alert.type)',
    'adminAlertSummary(resolvingAlert.type)',
  ]) {
    assert.equal(alerts.includes(expression), true, expression);
  }
  assert.match(operations, /adminAlertSummary\(alert\.type\)/);
  assert.doesNotMatch(alerts, /alert\.message|resolvingAlert\.message/);
  assert.doesNotMatch(operations, /alert\.message/);
});
