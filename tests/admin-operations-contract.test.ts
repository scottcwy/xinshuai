import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

async function exists(path: string) {
  await access(new URL(path, root));
}

test('operations monitoring API routes are admin-only and use the registered permission', async () => {
  await Promise.all([
    exists('src/routes/api/admin/operations/status.ts'),
    exists('src/routes/api/admin/operations/media.ts'),
  ]);
  const [status, media] = await Promise.all([
    read('src/routes/api/admin/operations/status.ts'),
    read('src/routes/api/admin/operations/media.ts'),
  ]);
  for (const source of [status, media]) {
    assert.match(source, /requireAdminPermission/);
    assert.match(source, /'operations\.read'/);
    assert.match(source, /Cache-Control': 'no-store'/);
    assert.match(
      source,
      /response\.headers\.set\('Cache-Control', 'no-store'\)/
    );
    assert.doesNotMatch(source, /respErr\(/);
  }
});

test('operations.read is registered and not granted to the teacher role by default', async () => {
  const [permissions, initRbac] = await Promise.all([
    read('src/core/auth/permissions.ts'),
    read('scripts/init-rbac.ts'),
  ]);
  assert.match(permissions, /code: 'operations\.read'/);
  assert.doesNotMatch(
    initRbac,
    /teacherPermissionCodes\s*=\s*\[[\s\S]*?['"]operations\.read['"]/
  );
});

test('operations pages exist and gate on the real admin role', async () => {
  await Promise.all([
    exists('src/routes/admin/operations/index.tsx'),
    exists('src/routes/admin/operations/media.tsx'),
  ]);
  const [index, media] = await Promise.all([
    read('src/routes/admin/operations/index.tsx'),
    read('src/routes/admin/operations/media.tsx'),
  ]);
  for (const source of [index, media]) {
    assert.match(source, /hasManagementRole\('admin'\)/);
    assert.match(source, /AdminForbiddenState/);
    assert.match(source, /retry: false/);
    assert.match(source, /STATUS_CACHE_MS = 30_000/);
    assert.match(source, /staleTime: STATUS_CACHE_MS/);
    assert.match(source, /enabled: isAdmin/);
  }
  assert.match(index, /\/api\/admin\/operations\/status/);
  assert.match(media, /\/api\/admin\/operations\/media/);
});

test('admin overview exposes a compact operations entry only for admins', async () => {
  const overview = await read('src/routes/admin/index.tsx');
  assert.match(overview, /hasManagementRole\('admin'\)/);
  assert.match(overview, /queryKey: \['admin-operations-summary'\]/);
  assert.match(overview, /enabled: isAdmin/);
  assert.match(overview, /\/api\/admin\/operations\/status/);
  assert.match(overview, /href="\/admin\/operations"/);
  assert.match(overview, /系统状态/);
});

test('admin overview distinguishes forbidden status access from service failures', async () => {
  const overview = await read('src/routes/admin/index.tsx');

  assert.match(
    overview,
    /statusQuery\.isError && \(\s*<AdminErrorState[\s\S]*?error=\{statusQuery\.error\}/
  );
  assert.match(overview, /title="系统状态获取失败"/);
});

test('monitoring service uses real project data and never fakes values', async () => {
  const service = await read('src/modules/operations/monitoring-service.ts');
  assert.match(service, /media_job/);
  assert.match(service, /worker_heartbeat/);
  assert.match(service, /storage_capacity_snapshot/);
  assert.match(service, /system_alert/);
  assert.match(service, /pg_stat_activity/);
  assert.match(service, /max_connections/);
  assert.match(service, /db_max_connections/);
  assert.doesNotMatch(service, /Math\.random|mock|Mock|模拟数据|前端伪造/);
});

test('frozen cloud monitoring scope stays out of the implementation', async () => {
  const files = await Promise.all([
    read('src/modules/operations/monitoring-service.ts'),
    read('src/routes/admin/operations/index.tsx'),
    read('src/routes/admin/operations/media.tsx'),
  ]);
  const joined = files.join('\n');
  for (const pattern of [
    /腾讯云/,
    /Cloud Monitor/,
    /cloudmonitor|CloudMonitor/,
    /CVM/,
    /账户余额/,
    /资源包/,
    /tencentcloud-sdk|qcloud/,
    /CAM/,
    /短信|邮件|企业微信告警/,
  ]) {
    assert.doesNotMatch(joined, pattern);
  }
});

test('spec and docs stay in sync with the implemented monitoring slice', async () => {
  await exists('docs/specs/admin-system-status-monitoring-v1.md');
  const [api, adr, spec] = await Promise.all([
    read('docs/backend/API.md'),
    read(
      'docs/backend/adr/0010-structured-public-content-and-capacity-snapshots.md'
    ),
    read('docs/specs/admin-system-status-monitoring-v1.md'),
  ]);
  assert.match(api, /GET \/api\/admin\/operations\/status/);
  assert.match(api, /GET \/api\/admin\/operations\/media/);
  assert.match(api, /operations\.read/);
  assert.match(adr, /系统状态监控/);
  assert.match(spec, /冻结范围/);
  assert.match(spec, /真实项目数据/);
});
