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
      requirePermission: 'admin.courses.read',
      items: [
        {
          href: '/admin/courses',
          label: '课程',
          requirePermission: 'admin.courses.read',
        },
        {
          href: '/admin/grading',
          label: '批改',
          requirePermission: 'admin.submissions.read',
        },
      ],
    },
  ];

  const visible = filterNavItems(items, ['admin.courses.*']);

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
          requirePermission: 'admin.course-orders.read',
        },
      ],
    },
  ];

  assert.deepEqual(filterNavItems(items, ['admin.courses.read']), []);
});

test('keeps unrestricted navigation when permissions are not required', () => {
  const items = [{ href: '/admin', label: '概览' }];

  assert.deepEqual(filterNavItems(items, []), items);
  assert.deepEqual(filterNavItems(items), items);
});
