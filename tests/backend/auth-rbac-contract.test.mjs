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

test('PostgreSQL identity schema supports active users and protected system roles', async () => {
  const schema = await read('src/config/db/schema.postgres.ts');

  assert.match(schema, /isActive:\s*boolean\('is_active'\)/);
  assert.match(schema, /isSystem:\s*boolean\('is_system'\)/);
  assert.match(schema, /export const userTag\s*=\s*table\(/);
});

test('management role vocabulary is limited to admin and teacher', async () => {
  const rbac = await read('src/core/auth/rbac.ts');

  assert.match(rbac, /ADMIN:\s*'admin'/);
  assert.match(rbac, /TEACHER:\s*'teacher'/);
  assert.doesNotMatch(rbac, /super_admin|editor|viewer|student/);
});

test('permissions are registered in code and exposed as a read-only registry', async () => {
  const permissions = await read('src/core/auth/permissions.ts');
  const route = await read('src/routes/api/admin/permissions.ts');

  assert.match(permissions, /export const REGISTERED_PERMISSIONS/);
  assert.match(permissions, /admin\.access/);
  assert.match(permissions, /courses\.read/);
  assert.match(permissions, /courses\.write/);
  assert.doesNotMatch(route, /handlers:\s*\{[^}]*\bPOST\b/s);
  assert.doesNotMatch(route, /handlers:\s*\{[^}]*\bPUT\b/s);
  assert.doesNotMatch(route, /handlers:\s*\{[^}]*\bDELETE\b/s);
});

test('effective permission contract uses the current-user namespace without coupling RBAC to auth session', async () => {
  const [api, architecture, context, integration] = await Promise.all([
    read('docs/backend/API.md'),
    read('docs/backend/ARCHITECTURE.md'),
    read('docs/backend/CONTEXT.md'),
    read('docs/backend/INTEGRATION.md'),
  ]);

  assert.match(api, /GET \/api\/me\/permissions/);
  assert.match(api, /managementRoles/);
  assert.match(api, /permissionCodes/);
  assert.match(api, /Cache-Control:\s*no-store/);
  assert.match(api, /普通 User.*空数组/s);
  assert.match(api, /没有有效.*管理角色.*permissionCodes.*空数组/s);
  assert.match(api, /自定义角色.*不能.*后台/s);
  assert.match(api, /课程对象级权限.*具体课程 API.*实时检查/s);
  assert.match(api, /FROZEN \/ IMPLEMENTED/);
  assert.doesNotMatch(api, /\/api\/admin\/me\/permissions/);
  assert.match(architecture, /\/api\/me\/permissions/);
  assert.match(architecture, /身份.*授权|授权.*身份/s);
  assert.match(context, /权限注册表/);
  assert.match(context, /有效权限/);
  assert.match(integration, /\/api\/me\/permissions/);
  assert.equal(
    await exists('docs/backend/adr/0008-current-user-effective-permissions.md'),
    true
  );
});

test('better-auth reads the unified email verification policy', async () => {
  const auth = await read('src/core/auth/index.ts');

  assert.match(auth, /isEmailVerificationEnabled/);
  assert.match(auth, /requireEmailVerification:\s*emailVerificationEnabled/);
  assert.doesNotMatch(auth, /requireEmailVerification:\s*true/);
});

test('registration flow has no invite-code gate while legacy invite tools remain isolated', async () => {
  const authRoutes = await read('src/routes/api/auth/$.ts');
  const redeemRoute = await read('src/routes/api/invite-codes/redeem.ts');
  const validateRoute = await read('src/routes/api/invite-codes/validate.ts');

  assert.doesNotMatch(authRoutes, /invite/i);
  assert.match(redeemRoute, /createFileRoute\('\/api\/invite-codes\/redeem'\)/);
  assert.match(
    validateRoute,
    /createFileRoute\('\/api\/invite-codes\/validate'\)/
  );
});

test('high-risk operations expose per-request current-password verification', async () => {
  const security = await read('src/core/auth/security.ts');

  assert.match(security, /export async function verifyCurrentPassword/);
  assert.match(security, /\.api\.verifyPassword/);
  assert.match(security, /password/);
});

test('RBAC routes use the frozen REST paths and remove legacy mapping routes', async () => {
  const roles = await read('src/routes/api/admin/roles/index.ts');
  const role = await read('src/routes/api/admin/roles/$roleId.ts');
  const rolePermissions = await read(
    'src/routes/api/admin/roles/$roleId/permissions.ts'
  );
  const userRoles = await read('src/routes/api/admin/users/$userId/roles.ts');

  assert.match(roles, /createFileRoute\('\/api\/admin\/roles\/'\)/);
  assert.doesNotMatch(roles, /handlers:\s*\{[^}]*\bPUT\b/s);
  assert.doesNotMatch(roles, /handlers:\s*\{[^}]*\bDELETE\b/s);
  assert.match(role, /createFileRoute\('\/api\/admin\/roles\/\$roleId'\)/);
  assert.match(role, /handlers:\s*\{[^}]*PATCH[^}]*DELETE/s);
  assert.match(
    rolePermissions,
    /createFileRoute\('\/api\/admin\/roles\/\$roleId\/permissions'\)/
  );
  assert.match(
    userRoles,
    /createFileRoute\('\/api\/admin\/users\/\$userId\/roles'\)/
  );
  assert.equal(
    await exists('src/routes/api/admin/roles/permissions.ts'),
    false
  );
  assert.equal(await exists('src/routes/api/admin/roles/assign.ts'), false);
});

test('RBAC routes use exact registered permissions and a fresh active session guard', async () => {
  const roles = await read('src/routes/api/admin/roles/index.ts');
  const permissions = await read('src/routes/api/admin/permissions.ts');
  const role = await read('src/routes/api/admin/roles/$roleId.ts');
  const session = await read('src/core/auth/session.ts');

  assert.match(roles, /roles\.read/);
  assert.match(roles, /roles\.write/);
  assert.match(role, /roles\.delete/);
  assert.match(permissions, /getPermissions/);
  assert.doesNotMatch(
    permissions,
    /createPermission|updatePermission|deletePermission/
  );
  assert.match(session, /isActive/);
  assert.match(session, /emailVerified/);
});

test('RBAC initialization materializes only code-registered permissions and admin/teacher system roles', async () => {
  const init = await read('scripts/init-rbac.ts');

  assert.match(init, /REGISTERED_PERMISSIONS/);
  assert.match(init, /name:\s*'admin'/);
  assert.match(init, /name:\s*'teacher'/);
  assert.match(init, /isSystem:\s*true/);
  assert.doesNotMatch(init, /super_admin|editor|viewer/);
  assert.doesNotMatch(init, /code:\s*'\*'/);
});

test('permission lookup joins role_permission explicitly', async () => {
  const service = await read('src/modules/rbac/service.ts');

  assert.match(
    service,
    /innerJoin\(rolePermission,\s*eq\(rolePermission\.roleId,\s*userRole\.roleId\)\)/s
  );
});

test('PostgreSQL RBAC relation timestamps have insert-safe defaults', async () => {
  const schema = await read('src/config/db/schema.postgres.ts');
  const relationTables = schema.match(
    /export const (rolePermission|userRole) = table\([\s\S]*?\n\);/g
  );

  assert.equal(relationTables?.length, 2);
  for (const table of relationTables || []) {
    assert.match(
      table,
      /updatedAt:\s*timestamp\('updated_at'\)\s*\.defaultNow\(\)/s
    );
  }
});

test('course_teacher is a unique object-level binding in every schema dialect', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /export const course = table\(/);
    assert.match(schema, /export const courseTeacher = table\(/);
    assert.match(schema, /uniqueIndex\('uq_course_teacher_course_user'\)/);
  }
});

test('course access checks are available to API routes and consult the binding relation', async () => {
  const session = await read('src/core/auth/session.ts');
  const service = await read('src/modules/courses/service.ts');

  assert.match(session, /requireCoursePermission/);
  assert.match(service, /courseTeacher/);
  assert.match(service, /ROLES\.ADMIN/);
  assert.match(service, /ROLES\.TEACHER/);
});

test('course teacher binding API uses course-scoped permissions', async () => {
  const route = await read(
    'src/routes/api/admin/courses/$courseId/teachers.ts'
  );

  assert.match(
    route,
    /createFileRoute\('\/api\/admin\/courses\/\$courseId\/teachers'\)/
  );
  assert.match(route, /courses\.read/);
  assert.match(route, /courses\.teachers\.write/);
  assert.match(route, /replaceCourseTeachers/);
});
