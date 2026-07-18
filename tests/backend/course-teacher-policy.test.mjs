import assert from 'node:assert/strict';
import test from 'node:test';

import { canAccessManagedCourse } from '../../src/modules/courses/policy.ts';

test('admin with the required permission can access any managed course', () => {
  assert.equal(
    canAccessManagedCourse({
      hasPermission: true,
      isAdmin: true,
      isTeacher: false,
      isBound: false,
    }),
    true
  );
});

test('teacher with the required permission can access only a bound course', () => {
  assert.equal(
    canAccessManagedCourse({
      hasPermission: true,
      isAdmin: false,
      isTeacher: true,
      isBound: true,
    }),
    true
  );
  assert.equal(
    canAccessManagedCourse({
      hasPermission: true,
      isAdmin: false,
      isTeacher: true,
      isBound: false,
    }),
    false
  );
});

test('missing permission or management role always denies course access', () => {
  assert.equal(
    canAccessManagedCourse({
      hasPermission: false,
      isAdmin: true,
      isTeacher: false,
      isBound: false,
    }),
    false
  );
  assert.equal(
    canAccessManagedCourse({
      hasPermission: true,
      isAdmin: false,
      isTeacher: false,
      isBound: true,
    }),
    false
  );
});
