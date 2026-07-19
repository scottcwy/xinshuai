import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const exists = async (path) => {
  try {
    await read(path);
    return true;
  } catch {
    return false;
  }
};

test('current-user permission route is implemented with a no-store effective projection', async () => {
  const routePath = 'src/routes/api/me/permissions.ts';
  assert.equal(await exists(routePath), true);
  const route = await read(routePath);

  assert.match(route, /createFileRoute\('\/api\/me\/permissions'\)/);
  assert.match(route, /requireActiveSessionUser/);
  assert.match(route, /Cache-Control/);
  assert.match(route, /getCurrentUserPermissions/);
  assert.doesNotMatch(route, /Authorization|Bearer/);
});

test('admin permission guard requires a management role before permission codes', async () => {
  const session = await read('src/core/auth/session.ts');

  assert.match(session, /requireManagementRole/);
  assert.match(session, /ROLES\.ADMIN/);
  assert.match(session, /ROLES\.TEACHER/);
  assert.match(session, /hasPermission/);
});

test('effective permission service returns stable management roles and registered codes', async () => {
  const service = await read('src/modules/rbac/service.ts');

  assert.match(service, /getCurrentUserPermissions/);
  assert.match(service, /MANAGEMENT_ROLES/);
  assert.match(service, /REGISTERED_PERMISSION_CODES/);
  assert.match(service, /sort/);
  assert.match(service, /new Set/);
});

test('admin user list uses frozen filters and batch role loading without credits or N+1', async () => {
  const route = await read('src/routes/api/admin/users/index.ts');
  const service = await read('src/modules/users/service.ts');
  const combined = `${route}\n${service}`;

  assert.match(combined, /requirePermission/);
  assert.match(combined, /users\.read/);
  assert.match(combined, /isActive/);
  assert.match(combined, /emailVerified/);
  assert.match(combined, /roleId/);
  assert.match(combined, /createdAt/);
  assert.match(combined, /userRole/);
  assert.doesNotMatch(combined, /getBalance|credits|Promise\.all/);
});

test('admin user status route delegates the transaction and current-password boundary', async () => {
  const routePath = 'src/routes/api/admin/users/$userId/status.ts';
  assert.equal(await exists(routePath), true);
  const route = await read(routePath);

  assert.match(route, /requirePermission/);
  assert.match(route, /users\.write/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(route, /verifyCurrentPassword/);
  assert.match(route, /isActive/);
  assert.match(route, /currentPassword/);
  assert.match(route, /updateUserStatus/);
});

test('user status service protects self-deactivation and locks effective admins in a transaction', async () => {
  const servicePath = 'src/modules/users/service.ts';
  assert.equal(await exists(servicePath), true);
  const service = await read(servicePath);

  assert.match(service, /updateUserStatus/);
  assert.match(service, /SELF_DEACTIVATION_FORBIDDEN/);
  assert.match(service, /LAST_ADMIN_REQUIRED/);
  assert.match(service, /\.for\(['"]update['"]\)|FOR UPDATE/);
  assert.match(service, /writeAuditLogInTransaction/);
  assert.match(service, /authSession/);
  assert.match(service, /transaction/);
});

test('role permission read returns roleId and stable permission ids', async () => {
  const route = await read('src/routes/api/admin/roles/$roleId/permissions.ts');
  const service = await read('src/modules/rbac/service.ts');

  assert.match(route, /respData/);
  assert.match(service, /ROLE_NOT_FOUND/);
  assert.match(service, /permissionId/);
  assert.match(service, /permission\.code/);
  assert.match(service, /orderBy/);
});
