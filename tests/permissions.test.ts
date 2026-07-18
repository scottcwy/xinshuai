import assert from 'node:assert/strict';
import test from 'node:test';

import {
  matchAllPermissions,
  matchAnyPermission,
  matchPermission,
} from '../src/core/auth/rbac';

// ---------------------------------------------------------------------------
// matchPermission — wildcard semantics from core/auth/rbac
// ---------------------------------------------------------------------------

test('matchPermission exact match', () => {
  assert.equal(matchPermission('admin.users.read', ['admin.users.read']), true);
});

test('matchPermission no match', () => {
  assert.equal(
    matchPermission('admin.users.read', ['admin.users.write']),
    false
  );
});

test('matchPermission wildcard at second level (admin.*)', () => {
  assert.equal(
    matchPermission('admin.users.read', ['admin.*']),
    true,
    'admin.* should match admin.users.read'
  );
  assert.equal(
    matchPermission('admin.orders.confirm', ['admin.*']),
    true,
    'admin.* should match admin.orders.confirm'
  );
});

test('matchPermission wildcard at third level (admin.users.*)', () => {
  assert.equal(
    matchPermission('admin.users.read', ['admin.users.*']),
    true,
    'admin.users.* should match admin.users.read'
  );
  assert.equal(
    matchPermission('admin.orders.read', ['admin.users.*']),
    false,
    'admin.users.* should NOT match admin.orders.read'
  );
});

test('matchPermission global wildcard (*)', () => {
  assert.equal(matchPermission('anything.here', ['*']), true);
  assert.equal(matchPermission('admin.users.read', ['*']), true);
});

test('matchPermission empty codes', () => {
  assert.equal(matchPermission('admin.users.read', []), false);
});

test('matchPermission partial wildcard — parent matches sub-resource', () => {
  const codes = ['admin.courses'];
  assert.equal(
    matchPermission('admin.courses.edit', codes),
    false,
    'exact prefix without .* should NOT be treated as wildcard'
  );
});

// ---------------------------------------------------------------------------
// matchAnyPermission
// ---------------------------------------------------------------------------

test('matchAnyPermission one of many', () => {
  assert.equal(
    matchAnyPermission(
      ['admin.users.read', 'admin.orders.read'],
      ['admin.orders.*']
    ),
    true
  );
});

test('matchAnyPermission none match', () => {
  assert.equal(
    matchAnyPermission(['admin.users.read'], ['admin.orders.*']),
    false
  );
});

test('matchAnyPermission empty required', () => {
  assert.equal(matchAnyPermission([], ['admin.*']), false);
});

// ---------------------------------------------------------------------------
// matchAllPermissions
// ---------------------------------------------------------------------------

test('matchAllPermissions all must match', () => {
  assert.equal(
    matchAllPermissions(['admin.users.read', 'admin.orders.read'], ['admin.*']),
    true
  );
});

test('matchAllPermissions one fails', () => {
  assert.equal(
    matchAllPermissions(['admin.users.read', 'course.manage'], ['admin.*']),
    false
  );
});

// ---------------------------------------------------------------------------
// Dashboard contract: teacher without admin.*
// ---------------------------------------------------------------------------

test('teacher has course.* but NOT admin.*', () => {
  const teacherCodes = ['course.teacher', 'media.read'];
  assert.equal(
    matchPermission('admin.*', teacherCodes),
    false,
    'teacher should not match admin.*'
  );
  assert.equal(
    matchPermission('course.teacher', teacherCodes),
    true,
    'teacher should match course.teacher'
  );
  assert.equal(
    matchPermission('course.*', ['course.*']),
    true,
    'exact wildcard in user codes should match itself'
  );
});
