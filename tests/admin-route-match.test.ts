import assert from 'node:assert/strict';
import test from 'node:test';

import { matchesAdminRoutePattern } from '../src/lib/admin-route-match';

test('admin route patterns match static and one-segment dynamic routes', () => {
  assert.equal(matchesAdminRoutePattern('/admin', '/admin'), true);
  assert.equal(matchesAdminRoutePattern('/admin/', '/admin'), true);
  assert.equal(
    matchesAdminRoutePattern('/admin/courses/:courseId', '/admin/courses/abc'),
    true
  );
  assert.equal(
    matchesAdminRoutePattern('/admin/courses/:courseId', '/admin/courses/'),
    false
  );
});

test('admin route patterns do not turn unknown descendants into registered pages', () => {
  assert.equal(
    matchesAdminRoutePattern('/admin/courses', '/admin/courses/abc/lessons'),
    false
  );
  assert.equal(
    matchesAdminRoutePattern(
      '/admin/courses/:courseId',
      '/admin/courses/abc/lessons'
    ),
    false
  );
  assert.equal(
    matchesAdminRoutePattern('/admin/courses/:courseId', '/admin/users/abc'),
    false
  );
});
