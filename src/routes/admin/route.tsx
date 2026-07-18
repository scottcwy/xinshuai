import { createFileRoute, Outlet } from '@tanstack/react-router';
import {
  Bell,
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
  { href: '/admin/site-config', permissions: ['admin.site-content.read'] },
  { href: '/admin/home-content', permissions: ['admin.site-content.read'] },
  { href: '/admin/cases', permissions: ['admin.portfolio.read'] },
  { href: '/admin/team', permissions: ['admin.team.read'] },
  { href: '/admin/brand', permissions: ['admin.brand.read'] },
  { href: '/admin/social-links', permissions: ['admin.social-accounts.read'] },
  { href: '/admin/inquiries', permissions: ['admin.inquiries.read'] },
  { href: '/admin/courses', permissions: ['admin.courses.read'] },
  { href: '/admin/grading', permissions: ['admin.submissions.read'] },
  { href: '/admin/learner-progress', permissions: ['admin.progress.read'] },
  { href: '/admin/users', permissions: ['admin.users.read'] },
  { href: '/admin/course-access', permissions: ['admin.course-access.read'] },
  { href: '/admin/course-orders', permissions: ['admin.course-orders.read'] },
  { href: '/admin/media', permissions: ['admin.media-assets.read'] },
  { href: '/admin/media-tasks', permissions: ['admin.media-jobs.read'] },
  { href: '/admin/storage', permissions: ['admin.storage.read'] },
  { href: '/admin/alerts', permissions: ['admin.alerts.read'] },
  { href: '/admin/audit-log', permissions: ['admin.audit-logs.read'] },
  { href: '/admin/roles', permissions: ['admin.roles.read'] },
  { href: '/admin/permissions', permissions: ['admin.permissions.read'] },
  { href: '/admin/settings', permissions: ['admin.settings.read'] },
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
  const groupSystem = m['common.systems.admin']();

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
          label: pending(m['admin.nav.site_config']()),
          requirePermission: 'admin.site-content.read',
        },
        {
          href: '/admin/home-content',
          label: pending(m['admin.nav.home_content']()),
          requirePermission: 'admin.site-content.read',
        },
        {
          href: '/admin/cases',
          label: pending(m['admin.nav.cases']()),
          requirePermission: 'admin.portfolio.read',
        },
        {
          href: '/admin/team',
          label: pending(m['admin.nav.team']()),
          requirePermission: 'admin.team.read',
        },
        {
          href: '/admin/brand',
          label: pending(m['admin.nav.brand']()),
          requirePermission: 'admin.brand.read',
        },
        {
          href: '/admin/social-links',
          label: pending(m['admin.nav.social_links']()),
          requirePermission: 'admin.social-accounts.read',
        },
        {
          href: '/admin/inquiries',
          label: m['admin.nav.inquiries'](),
          requirePermission: 'admin.inquiries.read',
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
          label: pending(m['admin.nav.courses']()),
          requirePermission: 'admin.courses.read',
        },
        {
          href: '/admin/grading',
          label: pending(m['admin.nav.grading']()),
          requirePermission: 'admin.submissions.read',
        },
        {
          href: '/admin/learner-progress',
          label: pending(m['admin.nav.learner_progress']()),
          requirePermission: 'admin.progress.read',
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
          requirePermission: 'admin.users.read',
        },
        {
          href: '/admin/course-access',
          label: pending(m['admin.nav.course_access']()),
          requirePermission: 'admin.course-access.read',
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
          label: pending(m['admin.nav.course_orders']()),
          requirePermission: 'admin.course-orders.read',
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
          label: pending(m['admin.nav.media_assets']()),
          requirePermission: 'admin.media-assets.read',
        },
        {
          href: '/admin/media-tasks',
          label: pending(m['admin.nav.media_tasks']()),
          requirePermission: 'admin.media-jobs.read',
        },
        {
          href: '/admin/storage',
          label: pending(m['admin.nav.storage_capacity']()),
          requirePermission: 'admin.storage.read',
        },
        {
          href: '/admin/alerts',
          label: pending(m['admin.nav.alerts']()),
          requirePermission: 'admin.alerts.read',
        },
        {
          href: '/admin/audit-log',
          label: pending(m['admin.nav.audit_log']()),
          requirePermission: 'admin.audit-logs.read',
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
          requirePermission: 'admin.roles.read',
        },
        {
          href: '/admin/permissions',
          label: m['admin.nav.permissions'](),
          requirePermission: 'admin.permissions.read',
        },
      ],
    },
  ];

  const footerNavItems: NavItem[] = [
    {
      href: '/admin/settings',
      label: m['admin.nav.settings'](),
      icon: Settings,
      requirePermission: 'admin.settings.read',
    },
    { href: '/', label: m['common.systems.home'](), icon: Home, newTab: true },
  ];

  return (
    <AppLayout
      navItems={navItems}
      footerNavItems={footerNavItems}
      brand={envConfigs.app_name}
      brandHref="/admin"
      profileHref="/settings/profile"
      requiredPermissions={[
        'admin.access',
        'admin.courses.read',
        'admin.submissions.read',
        'admin.progress.read',
        'admin.media-assets.read',
      ]}
      routePermissions={adminPagePermissions}
      permissionEndpoint="/api/admin/me/permissions"
      includeMembershipGate={false}
    >
      <Outlet />
    </AppLayout>
  );
}
