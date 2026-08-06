import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('audit log page consumes the frozen list and export contracts', async () => {
  const audit = await read('src/routes/admin/audit-log.tsx');

  assert.match(audit, /apiGet<PageResult<AuditLog>>/);
  assert.match(audit, /\/api\/admin\/audit-logs/);
  assert.match(audit, /apiDownload/);
  assert.match(audit, /\/api\/admin\/exports\/audit-logs\.csv/);
  assert.match(audit, /action/);
  assert.match(audit, /resourceType/);
  assert.doesNotMatch(audit, /resourceId/);
  assert.doesNotMatch(audit, /actorId/);
  assert.doesNotMatch(audit, /beforeJson/);
  assert.doesNotMatch(audit, /afterJson/);
  assert.match(audit, /createdAt/);
  assert.match(audit, /columnPreferenceKey="audit-logs"/);
});

test('audit log export exposes the current filters before download', async () => {
  const audit = await read('src/routes/admin/audit-log.tsx');

  assert.match(audit, /导出当前筛选/);
  assert.match(audit, /当前筛选/);
  assert.match(audit, /formatFilterSummary/);
  assert.doesNotMatch(audit, /对象标识|操作者标识/);
  assert.doesNotMatch(audit, /固定字段/);
  assert.doesNotMatch(audit, /beforeJson[\s\S]*变更前/);
  assert.doesNotMatch(audit, /afterJson[\s\S]*变更后/);
  assert.match(audit, /Dialog/);
  assert.match(audit, /AdminErrorState/);
  assert.match(
    audit,
    /exportMutation\.error && \([\s\S]*?compact[\s\S]*?\)\s*\}\s*<dl/
  );
});

test('audit export renders an action failure state and validates date ranges', async () => {
  const audit = await read('src/routes/admin/audit-log.tsx');

  assert.match(audit, /<AdminErrorState[\s\S]*title="导出审计记录失败"/);
  assert.match(audit, /validateDateRange/);
  assert.match(audit, /role="alert"/);
});

test('audit action and resource filters send canonical database values', async () => {
  const audit = await read('src/routes/admin/audit-log.tsx');

  assert.match(audit, /AUDIT_ACTION_FILTERS/);
  assert.match(audit, /AUDIT_RESOURCE_FILTERS/);
  assert.match(audit, /'role\.created': '新增角色'/);
  assert.match(audit, /role: '角色'/);
  assert.match(audit, /value=\{draftFilters\.action \|\| undefined\}/);
  assert.match(audit, /value=\{draftFilters\.resourceType \|\| undefined\}/);
  assert.doesNotMatch(audit, /\['action', '操作'\]/);
  assert.doesNotMatch(audit, /\['resourceType', '对象'\]/);
});

test('audit export clears stale mutation feedback when the dialog opens', async () => {
  const audit = await read('src/routes/admin/audit-log.tsx');

  assert.match(
    audit,
    /function openExportDialog\(\) \{\s*exportMutation\.reset\(\);\s*setExportOpen\(true\);\s*\}/
  );
  assert.match(
    audit,
    /<Dialog\s+open=\{exportOpen\}\s+onOpenChange=\{\(open\) =>/s
  );
  assert.match(audit, /openExportDialog/);
});
