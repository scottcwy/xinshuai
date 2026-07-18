import assert from 'node:assert/strict';
import test from 'node:test';

import { REGISTERED_PERMISSIONS } from '../../src/core/auth/permissions.ts';
import { MANAGEMENT_ROLES, matchPermission } from '../../src/core/auth/rbac.ts';
import {
  assertLastAdminProtected,
  assertPermissionCodesRegistered,
  assertRoleNameAllowed,
  assertSystemRoleMutationAllowed,
} from '../../src/modules/rbac/policy.ts';

test('management roles are an explicit closed set', () => {
  assert.deepEqual(Object.values(MANAGEMENT_ROLES).sort(), [
    'admin',
    'teacher',
  ]);
});

test('registered permission codes are unique and stable', () => {
  const codes = REGISTERED_PERMISSIONS.map((permission) => permission.code);

  assert.ok(codes.includes('admin.access'));
  assert.ok(codes.includes('courses.read'));
  assert.ok(codes.includes('courses.write'));
  assert.equal(new Set(codes).size, codes.length);
});

test('permission matching supports explicit and parent wildcard grants', () => {
  assert.equal(matchPermission('courses.read', ['courses.read']), true);
  assert.equal(matchPermission('courses.read', ['courses.*']), true);
  assert.equal(matchPermission('courses.read', ['admin.*']), false);
});

test('system role names are reserved for the closed built-in role set', () => {
  assert.doesNotThrow(() => assertRoleNameAllowed('content_editor'));
  assert.throws(
    () => assertRoleNameAllowed('admin'),
    (error) => error.code === 'RESERVED_ROLE_NAME'
  );
});

test('system role internal names cannot be changed', () => {
  assert.doesNotThrow(() =>
    assertSystemRoleMutationAllowed(
      { isSystem: true, name: 'admin' },
      { title: '管理员' }
    )
  );
  assert.throws(
    () =>
      assertSystemRoleMutationAllowed(
        { isSystem: true, name: 'admin' },
        { name: 'teacher' }
      ),
    (error) => error.code === 'SYSTEM_ROLE_NAME_IMMUTABLE'
  );
});

test('last active administrator cannot be removed', () => {
  assert.doesNotThrow(() => assertLastAdminProtected(2, true));
  assert.throws(
    () => assertLastAdminProtected(1, true),
    (error) => error.code === 'LAST_ADMIN_REQUIRED'
  );
  assert.doesNotThrow(() => assertLastAdminProtected(1, false));
});

test('role mappings accept only registered permission codes', () => {
  assert.doesNotThrow(() =>
    assertPermissionCodesRegistered(['courses.read', 'courses.write'])
  );
  assert.throws(
    () => assertPermissionCodesRegistered(['permissions.create']),
    (error) => error.code === 'PERMISSION_NOT_REGISTERED'
  );
});
