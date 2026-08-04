import { createFileRoute, Outlet } from '@tanstack/react-router';
import {
  Globe,
  GraduationCap,
  HardDrive,
  Home,
  LayoutDashboard,
  Settings,
  Shield,
  ShoppingCart,
  Users,
} from 'lucide-react';

import { envConfigs } from '@/config';
import { m } from '@/paraglide/messages.js';
import { adminUserMenuLabels } from '@/components/admin/admin-labels';
import {
  AppLayout,
  type AdminRoutePermissionRule,
} from '@/components/app-layout';
import type { NavItem } from '@/components/app-sidebar';

const p = m['admin.nav.pending_suffix'];

function pending(label: string) {
  return `${label}${p()}`;
}

const adminPagePermissions: AdminRoutePermissionRule[] = [
  { href: '/admin/site-config', permissions: ['site-content.read'] },
  { href: '/admin/home-content', permissions: ['site-content.read'] },
  { href: '/admin/cases', permissions: ['site-content.read'] },
  { href: '/admin/team', permissions: ['site-content.read'] },
  { href: '/admin/brand', permissions: ['site-content.read'] },
  { href: '/admin/social-links', permissions: ['site-content.read'] },
  { href: '/admin/inquiries', permissions: ['inquiries.read'] },
  { href: '/admin/courses', permissions: ['courses.read'] },
  { href: '/admin/courses/:courseId', permissions: ['courses.read'] },
  {
    href: '/admin/courses/:courseId/assignments',
    permissions: ['assignments.read'],
  },
  {
    href: '/admin/courses/:courseId/assignments/new',
    permissions: ['assignments.write'],
  },
  {
    href: '/admin/courses/:courseId/assignments/:assignmentId/edit',
    permissions: ['assignments.write'],
  },
  {
    href: '/admin/courses/:courseId/assignments/:assignmentId/versions/:versionId',
    permissions: ['assignments.read'],
  },
  { href: '/admin/grading', permissions: ['submissions.read'] },
  { href: '/admin/learner-progress', permissions: ['progress.read'] },
  { href: '/admin/users', permissions: ['users.read'] },
  { href: '/admin/users/:userId', permissions: ['users.read'] },
  { href: '/admin/course-access', permissions: ['course-access.read'] },
  { href: '/admin/course-orders', permissions: ['course-orders.read'] },
  { href: '/admin/media', permissions: ['media.read'] },
  { href: '/admin/media-tasks', permissions: ['media.read'] },
  { href: '/admin/alerts', permissions: ['alerts.read'] },
  { href: '/admin/audit-log', permissions: ['audit.read'] },
  { href: '/admin/operations', permissions: ['operations.read'] },
  { href: '/admin/operations/media', permissions: ['operations.read'] },
  { href: '/admin/roles', permissions: ['roles.read'] },
  { href: '/admin/permissions', permissions: ['roles.read'] },
  { href: '/admin/settings', permissions: ['settings.read'] },
];

export const Route = createFileRoute('/admin')({
  component: AdminLayout,
});

function AdminLayout() {
  const groupSite = m['admin.nav.site_content']();
  const groupAcademy = m['admin.nav.academy']();
  const groupUsers = m['admin.nav.users_and_access']();
  const groupOrders = m['admin.nav.course_orders_group']();
  const groupMedia = m['admin.nav.media_and_ops']();
  const groupSystem = m['admin.nav.system']();

  const navItems: NavItem[] = [
    // ── 概览 ──────────────────────────────────────────────
    {
      href: '/admin',
      label: m['admin.nav.overview'](),
      icon: LayoutDashboard,
      group: groupSystem,
    },

    // ── 官网内容 ──────────────────────────────────────────
    {
      href: '/admin/inquiries',
      label: m['admin.nav.site_content'](),
      icon: Globe,
      group: groupSite,
      items: [
        {
          href: '/admin/site-config',
          label: m['admin.nav.site_config'](),
          requirePermission: 'site-content.read',
        },
        {
          href: '/admin/home-content',
          label: m['admin.nav.home_content'](),
          requirePermission: 'site-content.read',
        },
        {
          href: '/admin/cases',
          label: m['admin.nav.cases'](),
          requirePermission: 'site-content.read',
        },
        {
          href: '/admin/team',
          label: m['admin.nav.team'](),
          requirePermission: 'site-content.read',
        },
        {
          href: '/admin/brand',
          label: m['admin.nav.brand'](),
          requirePermission: 'site-content.read',
        },
        {
          href: '/admin/social-links',
          label: m['admin.nav.social_links'](),
          requirePermission: 'site-content.read',
        },
        {
          href: '/admin/inquiries',
          label: m['admin.nav.inquiries'](),
          requirePermission: 'inquiries.read',
        },
      ],
    },

    // ── 学院运营 ──────────────────────────────────────────
    {
      href: '/admin/courses',
      label: m['admin.nav.academy'](),
      icon: GraduationCap,
      group: groupAcademy,
      items: [
        {
          href: '/admin/courses',
          label: m['admin.nav.courses'](),
          requirePermission: 'courses.read',
        },
        {
          href: '/admin/grading',
          label: m['admin.nav.grading'](),
          requirePermission: 'submissions.read',
        },
        {
          href: '/admin/learner-progress',
          label: m['admin.nav.learner_progress'](),
          requirePermission: 'progress.read',
        },
        {
          href: '/learn?preview=1',
          label: m['admin.nav.learner_preview'](),
          requirePermission: 'admin.access',
        },
      ],
    },

    // ── 用户与资格 ────────────────────────────────────────
    {
      href: '/admin/users',
      label: m['admin.nav.users_and_access'](),
      icon: Users,
      group: groupUsers,
      items: [
        {
          href: '/admin/users',
          label: m['admin.nav.users'](),
          requirePermission: 'users.read',
        },
        {
          href: '/admin/course-access',
          label: m['admin.nav.course_access'](),
          requirePermission: 'course-access.read',
        },
      ],
    },

    // ── 线下课程订单 ──────────────────────────────────────
    {
      href: '/admin/course-orders',
      label: m['admin.nav.course_orders_group'](),
      icon: ShoppingCart,
      group: groupOrders,
      items: [
        {
          href: '/admin/course-orders',
          label: m['admin.nav.course_orders'](),
          requirePermission: 'course-orders.read',
        },
      ],
    },

    // ── 媒体与运维 ────────────────────────────────────────
    {
      href: '/admin/media',
      label: m['admin.nav.media_and_ops'](),
      icon: HardDrive,
      group: groupMedia,
      items: [
        {
          href: '/admin/media',
          label: m['admin.nav.media_assets'](),
          requirePermission: 'media.read',
        },
        {
          href: '/admin/media-tasks',
          label: m['admin.nav.media_tasks'](),
          requirePermission: 'media.read',
        },
        {
          href: '/admin/alerts',
          label: m['admin.nav.alerts'](),
          requirePermission: 'alerts.read',
        },
        {
          href: '/admin/audit-log',
          label: m['admin.nav.audit_log'](),
          requirePermission: 'audit.read',
        },
        {
          href: '/admin/operations',
          label: m['admin.nav.operations'](),
          requirePermission: 'operations.read',
        },
      ],
    },

    // ── 系统管理 ──────────────────────────────────────────
    {
      href: '/admin/roles',
      label: m['admin.nav.rbac'](),
      icon: Shield,
      group: groupSystem,
      items: [
        {
          href: '/admin/roles',
          label: m['admin.nav.roles'](),
          requirePermission: 'roles.read',
        },
        {
          href: '/admin/permissions',
          label: m['admin.nav.permissions'](),
          requirePermission: 'roles.read',
        },
      ],
    },
    {
      href: '/admin/settings',
      label: m['admin.nav.settings'](),
      icon: Settings,
      group: groupSystem,
      requirePermission: 'settings.read',
    },
  ];

  const footerNavItems: NavItem[] = [
    { href: '/', label: m['common.systems.home'](), icon: Home, newTab: true },
  ];

  return (
    <AppLayout
      navItems={navItems}
      footerNavItems={footerNavItems}
      brand={envConfigs.app_name}
      brandHref="/admin"
      profileHref="/settings/profile"
      requiredPermissions={['admin.access']}
      unauthorizedRedirect="/learn"
      routePermissions={adminPagePermissions}
      failClosedUnknownRoutes
      includeMembershipGate={false}
      userMenuLabels={adminUserMenuLabels}
    >
      <Outlet />
    </AppLayout>
  );
}
