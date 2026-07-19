import assert from 'node:assert/strict';
import test from 'node:test';

import { filterNavItems } from '../src/lib/admin-nav';

test('filters dashboard navigation by concrete permission codes', () => {
  const items = [
    {
      href: '/admin',
      label: '概览',
    },
    {
      href: '/admin/courses',
      label: '学院运营',
      requirePermission: 'courses.read',
      items: [
        {
          href: '/admin/courses',
          label: '课程',
          requirePermission: 'courses.read',
        },
        {
          href: '/admin/grading',
          label: '批改',
          requirePermission: 'submissions.read',
        },
      ],
    },
  ];

  const visible = filterNavItems(items, ['courses.read']);

  assert.deepEqual(
    visible.map((item) => item.href),
    ['/admin', '/admin/courses']
  );
  assert.deepEqual(
    visible[1]?.items?.map((item) => item.href),
    ['/admin/courses']
  );
});

test('hides a permission-gated parent when no child is visible', () => {
  const items = [
    {
      href: '/admin/orders',
      label: '订单',
      items: [
        {
          href: '/admin/orders',
          label: '订单列表',
          requirePermission: 'course-orders.read',
        },
      ],
    },
  ];

  assert.deepEqual(filterNavItems(items, ['courses.read']), []);
});

test('keeps unrestricted navigation when permissions are not required', () => {
  const items = [{ href: '/admin', label: '概览' }];

  assert.deepEqual(filterNavItems(items, []), items);
  assert.deepEqual(filterNavItems(items), items);
});

test('admin and teacher permission sets produce different Dashboard menus', () => {
  const items = [
    { href: '/admin', label: '概览' },
    {
      href: '/admin/courses',
      label: '学院运营',
      items: [
        {
          href: '/admin/courses',
          label: '课程',
          requirePermission: 'courses.read',
        },
        {
          href: '/admin/grading',
          label: '批改',
          requirePermission: 'submissions.read',
        },
      ],
    },
    {
      href: '/admin/users',
      label: '用户与资格',
      requirePermission: 'users.read',
    },
    {
      href: '/admin/roles',
      label: '权限管理',
      requirePermission: 'roles.read',
    },
  ];

  const admin = filterNavItems(items, [
    'admin.access',
    'courses.read',
    'submissions.read',
    'users.read',
    'roles.read',
  ]);
  const teacher = filterNavItems(items, [
    'admin.access',
    'courses.read',
    'submissions.read',
  ]);

  assert.deepEqual(
    admin.map((item) => item.href),
    ['/admin', '/admin/courses', '/admin/users', '/admin/roles']
  );
  assert.deepEqual(
    teacher.map((item) => item.href),
    ['/admin', '/admin/courses']
  );
  assert.deepEqual(
    teacher[1]?.items?.map((item) => item.href),
    ['/admin/courses', '/admin/grading']
  );
});
