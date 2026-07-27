import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('implemented Dashboard list pages share Query and table refresh semantics', async () => {
  const pages = [
    'users/index.tsx',
    'courses/index.tsx',
    'permissions.tsx',
    'roles.tsx',
    'alerts.tsx',
    'audit-log.tsx',
    'course-orders.tsx',
  ];

  for (const page of pages) {
    const source = await readFile(
      new URL(`src/routes/admin/${page}`, root),
      'utf8'
    );

    assert.match(source, /useQuery\(/, `${page} must use TanStack Query`);
    assert.match(source, /retry: false/, `${page} must fail fast`);
    assert.match(
      source,
      /placeholderData: keepPreviousData/,
      `${page} must retain previous rows while fetching`
    );
    assert.match(source, /<DataTable/, `${page} must use the shared table`);
    assert.match(source, /onRefresh=\{\(\) => .*\.refetch\(\)\}/s);
    assert.match(source, /loading=\{.*\.isFetching\}/s);
    assert.match(source, /error=\{.*\.error\}/s);
    assert.match(source, /columnPreferenceKey=/);
  }
});

test('filter pages keep draft values separate from submitted Query filters', async () => {
  const pages = ['alerts.tsx', 'audit-log.tsx'];

  for (const page of pages) {
    const source = await readFile(
      new URL(`src/routes/admin/${page}`, root),
      'utf8'
    );

    assert.match(source, /draftFilters/);
    assert.match(source, /setFilters\(/);
    assert.match(source, /validateDateRange/);
    assert.match(source, /setPage\(1\)/);
  }
});

test('implemented Dashboard tables expose page-specific accessible names', async () => {
  const labels: Record<string, string> = {
    'users/index.tsx': '用户列表',
    'courses/index.tsx': '课程列表',
    'permissions.tsx': '权限码列表',
    'roles.tsx': '角色列表',
    'alerts.tsx': '系统告警列表',
    'audit-log.tsx': '审计日志列表',
    'course-orders.tsx': '线下课程订单列表',
  };

  for (const [page, label] of Object.entries(labels)) {
    const source = await readFile(
      new URL(`src/routes/admin/${page}`, root),
      'utf8'
    );
    assert.match(source, new RegExp(`tableLabel="${label}"`), page);
  }
});
