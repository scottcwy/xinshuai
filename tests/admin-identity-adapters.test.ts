import assert from 'node:assert/strict';
import test from 'node:test';

async function loadAdapters() {
  return import('../src/routes/admin/-identity-types').catch((error) => {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ERR_MODULE_NOT_FOUND') return null;
    throw error;
  });
}

test('identity adapters normalize users and roles from snake_case responses', async () => {
  const adapters = await loadAdapters();
  assert.ok(adapters, 'identity adapter module should exist');

  assert.deepEqual(
    adapters.normalizeAdminUser({
      id: 'user-1',
      name: '张三',
      email: 'zhang@example.com',
      email_verified: true,
      is_active: false,
      image: null,
      created_at: '2026-07-01T00:00:00.000Z',
      updated_at: '2026-07-02T00:00:00.000Z',
      roles: [
        {
          role_id: 'role-1',
          role_name: 'teacher',
          role_title: '教师',
          expires_at: null,
        },
      ],
    }),
    {
      id: 'user-1',
      name: '张三',
      email: 'zhang@example.com',
      emailVerified: true,
      isActive: false,
      image: null,
      createdAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-02T00:00:00.000Z',
      roles: [
        {
          roleId: 'role-1',
          roleName: 'teacher',
          roleTitle: '教师',
          expiresAt: null,
        },
      ],
    }
  );

  assert.deepEqual(
    adapters.normalizeAdminRole({
      id: 'role-1',
      name: 'teacher',
      title: '教师',
      description: null,
      status: 'active',
      is_system: true,
      permission_ids: ['permission-1'],
    }),
    {
      id: 'role-1',
      name: 'teacher',
      title: '教师',
      description: null,
      status: 'active',
      isSystem: true,
      permissionIds: ['permission-1'],
    }
  );
});

test('identity adapters normalize permission registry and role assignment responses', async () => {
  const adapters = await loadAdapters();
  assert.ok(adapters, 'identity adapter module should exist');

  assert.deepEqual(
    adapters.normalizeAdminPermission({
      id: 'permission-1',
      code: 'courses.read',
      resource: 'courses',
      action: 'read',
      title: '读取课程',
      description: '查看课程',
    }),
    {
      id: 'permission-1',
      code: 'courses.read',
      resource: 'courses',
      action: 'read',
      title: '读取课程',
      description: '查看课程',
    }
  );

  assert.deepEqual(
    adapters.normalizeAdminRolePermissions({
      role_id: 'role-1',
      permission_ids: ['permission-1', 'permission-2'],
    }),
    {
      roleId: 'role-1',
      permissionIds: ['permission-1', 'permission-2'],
    }
  );
});

test('identity adapters fail closed to stable empty values for malformed records', async () => {
  const adapters = await loadAdapters();
  assert.ok(adapters, 'identity adapter module should exist');

  assert.deepEqual(adapters.normalizeAdminPermission(null), {
    id: undefined,
    code: '',
    resource: '',
    action: '',
    title: '',
    description: undefined,
  });
  assert.deepEqual(adapters.normalizeAdminRolePermissions(null), {
    roleId: '',
    permissionIds: [],
  });
});
