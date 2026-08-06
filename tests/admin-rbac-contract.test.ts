import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('RBAC navigation uses backend registered read permission codes', async () => {
  const route = await read('src/routes/admin/route.tsx');

  assert.match(route, /permissions: \['roles\.read'\]/);
  assert.match(route, /requirePermission: 'roles\.read'/);
  assert.doesNotMatch(route, /admin\.(roles|permissions)\.read/);
});

test('admin navigation uses canonical registered codes for implemented resources', async () => {
  const route = await read('src/routes/admin/route.tsx');

  for (const code of [
    'site-content.read',
    'inquiries.read',
    'courses.read',
    'submissions.read',
    'progress.read',
    'users.read',
    'course-access.read',
    'course-orders.read',
    'media.read',
    'alerts.read',
    'audit.read',
  ]) {
    assert.match(route, new RegExp(code.replace('.', '\\.')));
  }

  assert.doesNotMatch(
    route,
    /admin\.(site-content|inquiries|courses|submissions|progress|users|course-access|course-orders|media-assets|media-jobs|alerts|audit-logs)\.read/
  );
  assert.doesNotMatch(
    route,
    /admin\.(portfolio|team|brand|social-accounts|storage|settings)\.read/
  );
});

test('implemented resource pages use registered permissions and real contracts', async () => {
  const route = await read('src/routes/admin/route.tsx');
  const layout = await read('src/components/app-layout.tsx');
  const settings = await read('src/routes/admin/settings.tsx');

  assert.match(
    route,
    /\{ href: '\/admin\/cases', permissions: \['site-content\.read'\] \}/
  );
  assert.match(
    route,
    /\{ href: '\/admin\/team', permissions: \['site-content\.read'\] \}/
  );
  assert.doesNotMatch(route, /\/admin\/storage/);
  assert.match(
    route,
    /\{ href: '\/admin\/settings', permissions: \['settings\.read'\] \}/
  );
  assert.doesNotMatch(route, /contract:/);
  assert.doesNotMatch(layout, /pageContract/);
  assert.doesNotMatch(settings, /AdminContractRoutePage/);
  assert.match(settings, /\/api\/admin\/config/);
  assert.match(settings, /settings\.write/);
});

test('admin shell gates entry with the explicit Dashboard permission', async () => {
  const route = await read('src/routes/admin/route.tsx');

  assert.match(route, /requiredPermissions=\{\['admin\.access'\]\}/);
  assert.doesNotMatch(
    route,
    /requiredPermissions=\{\[[\s\S]*admin\.courses\.read/
  );
});

test('admin shell sends users without admin access to a dedicated forbidden page', async () => {
  const route = await read('src/routes/admin/route.tsx');

  assert.match(route, /unauthorizedRedirect="\/forbidden"/);
  assert.doesNotMatch(route, /unauthorizedRedirect="\/settings"/);
});

test('business billing navigation is absent from the admin shell', async () => {
  const route = await read('src/routes/admin/route.tsx');

  assert.doesNotMatch(
    route,
    /admin\.nav\.(billing|payments|subscriptions|credits|invite_codes)/
  );
  assert.doesNotMatch(
    route,
    /\/admin\/(payments|subscriptions|credits|invite-codes)/
  );
});

test('shared Dashboard errors keep 401 in a recoverable state', async () => {
  const state = await read('src/components/admin/admin-state.tsx');
  const table = await read('src/components/data-table.tsx');

  assert.match(state, /error\.isUnauthorized/);
  assert.doesNotMatch(state, /callbackUrl/);
  assert.doesNotMatch(state, /router\.push\(/);
  assert.match(state, /刷新页面/);
  assert.match(table, /<AdminErrorState/);
  assert.match(table, /onRetry=\{onRefresh \? handleRefresh : undefined\}/);
  assert.doesNotMatch(table, /error\.isUnauthorized/);
  assert.doesNotMatch(table, /usePathname|useRouter/);
});

test('shared Dashboard errors distinguish a missing resource from a failed request', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /status === 404/);
  assert.match(state, /资源不存在/);
});

test('AppLayout delegates permission-query 401 handling to the shared error state', async () => {
  const layout = await read('src/components/app-layout.tsx');

  assert.doesNotMatch(
    layout,
    /if \(permissionsQuery\.isError\) \{[\s\S]*?error\.isUnauthorized[\s\S]*?router\.push\(/
  );
  assert.match(
    layout,
    /<AdminErrorState[\s\S]*onRetry=\{\(\) => permissionsQuery\.refetch\(\)\}/
  );
  assert.match(layout, /retrying=\{permissionsQuery\.isFetching\}/);
  assert.match(
    layout,
    /if \(permissionsQuery\.isPending\) return;\s*if \(permissionsQuery\.isError\) return;/
  );
});

test('permission bootstrap contract failures can be rechecked in place', async () => {
  const layout = await read('src/components/app-layout.tsx');
  const state = await read('src/components/admin/admin-state.tsx');
  const notFoundStart = layout.indexOf(
    'if (error instanceof ApiError && error.status === 404)'
  );
  const forbiddenStart = layout.indexOf(
    'if (error instanceof ApiError && error.isForbidden)',
    notFoundStart
  );
  const notFoundBranch = layout.slice(notFoundStart, forbiddenStart);
  const contractStart = state.indexOf('export function AdminContractState');
  const unavailableStart = state.indexOf(
    'export function AdminUnavailableRouteState',
    contractStart
  );
  const contractState = state.slice(contractStart, unavailableStart);

  assert.match(
    notFoundBranch,
    /<AdminContractState[\s\S]*onRetry=\{\(\) => permissionsQuery\.refetch\(\)\}[\s\S]*retrying=\{permissionsQuery\.isFetching\}/
  );
  assert.match(contractState, /onRetry\?: \(\) => void/);
  assert.match(contractState, /aria-label="重新检查状态"/);
});

test('the shared admin entry is gated by the concrete admin.access permission', async () => {
  const menu = await read('src/components/site-user-menu.tsx');

  assert.match(menu, /hasPermission\('admin\.access'\)/);
  assert.doesNotMatch(menu, /data\?\.isAdmin/);
});

test('permission queries default to the frozen current-user projection endpoint', async () => {
  const hook = await read('src/hooks/use-user-permissions.ts');

  assert.match(hook, /endpoint = '\/api\/me\/permissions'/);
  assert.doesNotMatch(
    hook,
    /\/api\/admin\/me\/permissions|\/api\/user\/permissions/
  );
});

test('permission compatibility metadata derives admin access from the concrete code', async () => {
  const hook = await read('src/hooks/use-user-permissions.ts');

  assert.match(hook, /matchPermission\('admin\.access', codes\)/);
  assert.doesNotMatch(hook, /matchPermission\('admin\.\*', codes\)/);
});

test('Dashboard auth and list queries fail fast for stable error states', async () => {
  const hook = await read('src/hooks/use-user-permissions.ts');
  const pages = await Promise.all([
    read('src/routes/admin/users/index.tsx'),
    read('src/routes/admin/courses/index.tsx'),
    read('src/routes/admin/permissions.tsx'),
    read('src/routes/admin/roles.tsx'),
  ]);

  assert.match(hook, /retry: false/);
  for (const page of pages) assert.match(page, /retry: false/);
});

test('roles page uses only frozen RBAC endpoints and current-password writes', async () => {
  const roles = await read('src/routes/admin/roles.tsx');

  assert.match(roles, /apiGet<PageResult<Role>>/);
  assert.match(roles, /pageQuery\('\/api\/admin\/roles'/);
  assert.match(roles, /apiPost\('\/api\/admin\/roles'/);
  assert.match(roles, /apiPatch\(`\/api\/admin\/roles\/\$\{/);
  assert.match(roles, /apiDelete\(`\/api\/admin\/roles\/\$\{/);
  assert.match(roles, /currentPassword/);
  assert.match(roles, /roles\.permissions\.write/);
  assert.doesNotMatch(roles, /\/api\/admin\/roles\/permissions/);
  assert.match(
    roles,
    /<AdminErrorState[\s\S]*permissionRegistryQuery\.refetch\(\)[\s\S]*rolePermissionsQuery\.refetch\(\)[\s\S]*retrying=\{[\s\S]*permissionRegistryQuery\.isFetching[\s\S]*rolePermissionsQuery\.isFetching[\s\S]*\}[\s\S]*compact/
  );
});

test('role list translates backend statuses into user-facing labels', async () => {
  const roles = await read('src/routes/admin/roles.tsx');
  const labels = await read('src/components/admin/admin-labels.ts');

  assert.match(roles, /adminStatusLabel/);
  assert.match(labels, /active:\s*'启用'/);
  assert.match(
    roles,
    /cell: \(r\) => \(r\.isSystem \? '系统角色' : adminStatusLabel\(r\.status\)\)/
  );
});

test('role permission writes fail closed and refresh the role query', async () => {
  const roles = await read('src/routes/admin/roles.tsx');

  assert.match(roles, /if \(!canEditRolePermissions\) return;/);
  assert.match(roles, /permRole\?\.isSystem !== true/);
  assert.match(
    roles,
    /setPermissionPassword\(''\);[\s\S]*queryClient\.invalidateQueries\(\{ queryKey: \['admin-roles'\] \}\)/
  );
});

test('system role permissions remain read-only in the Dashboard', async () => {
  const roles = await read('src/routes/admin/roles.tsx');

  assert.match(roles, /系统内置角色的权限由平台维护/);
  assert.match(roles, /!canEditRolePermissions/);
  assert.doesNotMatch(roles, /admin\/teacher/);
});

test('role permission dialog explains incomplete assignments in business language', async () => {
  const roles = await read('src/routes/admin/roles.tsx');

  assert.doesNotMatch(roles, /AdminContractState/);
  assert.match(
    roles,
    /permissionAssignmentReady &&[\s\S]*?permissionRegistryQuery\.isSuccess &&[\s\S]*?permissionItems\.map/
  );
  assert.match(roles, /权限信息暂时无法完整显示，请重新打开后再试/);
  assert.doesNotMatch(roles, /权限注册表 id: string/);
});

test('role deletion confirmation names the target and consequence before password entry', async () => {
  const roles = await read('src/routes/admin/roles.tsx');

  assert.match(roles, /deletingRole\.title/);
  assert.doesNotMatch(roles, /deletingRole\.name/);
  assert.doesNotMatch(roles, /内部名称/);
  assert.match(roles, /delete_confirm/);
  assert.match(roles, /delete-role-password/);
  assert.match(roles, /variant="destructive"/);
});

test('role writes expose conflicts with an explicit reload action', async () => {
  const roles = await read('src/routes/admin/roles.tsx');

  assert.match(roles, /AdminConflictState/);
  assert.match(roles, /error\.isConflict/);
  assert.match(roles, /refetchQueries\(\{ queryKey: \['admin-roles'\] \}\)/);
});

test('role write failures use shared status handling and keep retry variables', async () => {
  const roles = await read('src/routes/admin/roles.tsx');

  assert.match(roles, /const \[writeError, setWriteError\]/);
  assert.match(roles, /title="操作失败"/);
  assert.match(roles, /function retryWrite\(\)/);
  assert.match(roles, /\.variables/);
  assert.match(roles, /setWriteError\(error\)/);
  assert.doesNotMatch(roles, /toast\.error\(error\.message\)/);
  assert.match(roles, /createMutation\.error === writeError[\s\S]*compact/);
  assert.match(roles, /editMutation\.error === writeError[\s\S]*compact/);
  assert.match(roles, /deleteMutation\.error === writeError[\s\S]*compact/);
  assert.match(
    roles,
    /savePermissionsMutation\.error === writeError[\s\S]*compact/
  );
});

test('role action icons expose hover labels and clear stale feedback', async () => {
  const roles = await read('src/routes/admin/roles.tsx');

  assert.match(roles, /aria-label=\{`管理 \$\{r\.title\} 的权限`\}/);
  assert.match(roles, /title=\{`管理 \$\{r\.title\} 的权限`\}/);
  assert.match(roles, /function clearWriteFeedback\(\)/);
  assert.match(
    roles,
    /function openEdit\(r: Role\) \{\s*clearWriteFeedback\(\)/
  );
  assert.match(
    roles,
    /function openDelete\(r: Role\) \{\s*clearWriteFeedback\(\)/
  );
  assert.match(
    roles,
    /function openPermissions\(r: Role\) \{\s*clearWriteFeedback\(\)/
  );
});

test('permissions page is a read-only paginated table', async () => {
  const permissions = await read('src/routes/admin/permissions.tsx');

  assert.match(permissions, /pageQuery\('\/api\/admin\/permissions'/);
  assert.match(permissions, /DataTable/);
  assert.doesNotMatch(permissions, /apiPost|apiPut|apiPatch|apiDelete/);
  assert.doesNotMatch(permissions, /AdminContractRoutePage/);
});
