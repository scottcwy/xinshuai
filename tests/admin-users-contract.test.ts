import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('users page uses the frozen list endpoint and shared table states', async () => {
  const users = await read('src/routes/admin/users/index.tsx');
  const table = await read('src/components/data-table.tsx');

  assert.match(users, /pageQuery\('\/api\/admin\/users'/);
  assert.match(
    users,
    /queryKey: \['admin-users', page, debouncedSearch, filters\]/
  );
  assert.match(users, /loading=\{listQuery\.isFetching\}/);
  assert.match(users, /error=\{listQuery\.error\}/);
  assert.match(users, /onRefresh=\{\(\) => listQuery\.refetch\(\)\}/);
  assert.match(table, /error \? \(/);
  assert.match(table, /loading && data\.length === 0/);
  assert.match(table, /<AdminErrorState/);
  assert.match(table, /retrying=\{busy\}/);
});

test('users page sends the frozen status, verification, and role filters', async () => {
  const users = await read('src/routes/admin/users/index.tsx');

  for (const field of ['isActive', 'emailVerified', 'roleId']) {
    assert.match(users, new RegExp(field));
  }
  assert.match(
    users,
    /queryKey: \['admin-users', page, debouncedSearch, filters\]/
  );
  assert.match(users, /角色筛选|管理角色/);
  assert.match(users, /enabled: canReadRoles/);
  assert.match(users, /setPage\(1\)/);
});

test('users page consumes the frozen identity fields without inventing tags', async () => {
  const users = await read('src/routes/admin/users/index.tsx');

  assert.match(users, /AdminPageHeader/);
  assert.match(users, /isActive/);
  assert.match(users, /emailVerified/);
  assert.match(users, /roles/);
  assert.match(users, /isActive.*emailVerified|emailVerified.*isActive/s);
  assert.doesNotMatch(users, /user\.tags|tags:/);
});

test('Dashboard does not promise an unavailable administrator email reset route', async () => {
  const dashboard = await read('docs/dashboard/README.md');
  const blockers = await read('docs/dashboard/BACKEND-BLOCKERS.md');

  assert.doesNotMatch(dashboard, /管理员可以禁用用户和发起邮箱重置/);
  assert.match(dashboard, /V1 不提供管理员绕过验证的邮箱重置入口/);
  assert.match(blockers, /email-reset/);
  assert.match(blockers, /不渲染邮箱重置入口/);
});

test('Dashboard permission bootstrap consumes the frozen current-user projection', async () => {
  const hook = await read('src/hooks/use-user-permissions.ts');
  const layout = await read('src/components/app-layout.tsx');
  const route = await read('src/routes/admin/route.tsx');

  assert.match(hook, /permissionCodes/);
  assert.match(hook, /managementRoles/);
  assert.match(hook, /endpoint = '\/api\/me\/permissions'/);
  assert.doesNotMatch(hook, /\/api\/(admin\/me|user)\/permissions/);
  assert.doesNotMatch(layout, /\/api\/admin\/me\/permissions/);
  assert.doesNotMatch(route, /permissionEndpoint/);
});

test('permission projection keeps management roles for object-scope UI decisions', async () => {
  const hook = await read('src/hooks/use-user-permissions.ts');

  assert.match(hook, /managementRoles/);
  assert.match(hook, /hasManagementRole/);
  assert.match(hook, /managementRoles\.includes\(role\)/);
});

test('users page links each row to the frozen user detail route', async () => {
  const users = await read('src/routes/admin/users/index.tsx');
  const route = await read('src/routes/admin/route.tsx');

  assert.match(users, /\/admin\/users\/\$\{encodeURIComponent\(user\.id\)\}/);
  assert.match(
    route,
    /href: '\/admin\/users\/:userId', permissions: \['users\.read'\]/
  );
});

test('user detail consumes identity, status, and role management contracts', async () => {
  const detail = await read('src/routes/admin/users/$userId.tsx');

  assert.match(detail, /createFileRoute\('\/admin\/users\/\$userId'\)/);
  assert.match(
    detail,
    /\/api\/admin\/users\/\$\{encodeURIComponent\(userId\)\}/
  );
  assert.match(
    detail,
    /\/api\/admin\/users\/\$\{encodeURIComponent\(input\.userId\)\}\/status/
  );
  assert.match(
    detail,
    /\/api\/admin\/users\/\$\{encodeURIComponent\(input\.userId\)\}\/roles/
  );
  assert.match(detail, /apiGet<PageResult<RoleOption>>/);
  assert.match(detail, /pageQuery\('\/api\/admin\/roles'/);
  assert.match(detail, /isActive/);
  assert.match(detail, /emailVerified/);
  assert.match(detail, /roles/);
  assert.match(detail, /currentPassword/);
  assert.match(detail, /roleIds/);
  assert.match(detail, /useForm/);
});

test('user detail preserves high-risk failure states and refreshes affected queries', async () => {
  const detail = await read('src/routes/admin/users/$userId.tsx');

  assert.match(detail, /AdminLoadingState|Skeleton/);
  assert.match(detail, /AdminErrorState/);
  assert.match(detail, /AdminNotFoundState|status === 404|isNotFound/);
  assert.match(detail, /AdminConflictState/);
  assert.match(detail, /statusMutation\.variables/);
  assert.match(detail, /rolesMutation\.variables/);
  assert.match(detail, /isPending/);
  assert.match(detail, /queryClient\.invalidateQueries/);
  assert.match(detail, /userForm\.reset\(\)|statusForm\.reset\(\)/);
  assert.match(detail, /rolesForm\.reset\(\)|roleForm\.reset\(\)/);
  assert.match(detail, /目标用户/);
  assert.match(detail, /操作后果/);
});
