'use client';

import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useSession } from '@/core/auth/client';
import { usePathname, useRouter } from '@/core/i18n/navigation';
import { matchesAdminRoutePattern } from '@/lib/admin-route-match';
import { ApiError, apiGet } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminContractState,
  AdminErrorState,
  AdminForbiddenState,
  AdminShellLoadingState,
  AdminUnavailableRouteState,
} from '@/components/admin/admin-state';
import { AppSidebar, type NavItem } from '@/components/app-sidebar';
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { UserMenu, type UserMenuLabels } from '@/components/user-menu';

export interface AdminRoutePermissionRule {
  href: string;
  permissions?: string[];
}

export function AppLayout({
  children,
  navItems,
  footerNavItems,
  brand,
  brandHref = '/',
  mobileBrand,
  headerExtra,
  profileHref,
  requirePermission,
  requiredPermissions,
  routePermissions,
  failClosedUnknownRoutes = false,
  permissionEndpoint,
  includeMembershipGate = true,
  unauthorizedRedirect = '/forbidden',
  userMenuLabels,
}: {
  children: React.ReactNode;
  navItems: NavItem[];
  footerNavItems?: NavItem[];
  brand: React.ReactNode;
  brandHref?: string;
  mobileBrand?: React.ReactNode;
  headerExtra?: React.ReactNode;
  profileHref?: string;
  requirePermission?: string;
  requiredPermissions?: string[];
  routePermissions?: AdminRoutePermissionRule[];
  failClosedUnknownRoutes?: boolean;
  permissionEndpoint?: string;
  includeMembershipGate?: boolean;
  unauthorizedRedirect?: string;
  userMenuLabels?: UserMenuLabels;
}) {
  const { data: session, isPending } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  // Guard against a double redirect: useLocation() flips to "/sign-in" the moment
  // we navigate (while this layout is still mounted), which would otherwise re-fire
  // the effect and overwrite callbackUrl with the sign-in path itself.
  const redirectingRef = useRef(false);

  const userInfoQuery = useQuery({
    queryKey: ['user-info', session?.user?.id],
    queryFn: () => apiGet<{ needsInvite?: boolean }>('/api/user/info'),
    staleTime: 60_000,
    enabled: includeMembershipGate && Boolean(session?.user?.id),
  });
  const needsInvite =
    includeMembershipGate && userInfoQuery.data?.needsInvite === true;
  const permissionCodes =
    requiredPermissions ?? (requirePermission ? [requirePermission] : []);
  const permissionGate = permissionCodes.length > 0;
  const pagePermissionRule = routePermissions?.find((rule) =>
    matchesAdminRoutePattern(rule.href, pathname)
  );
  const pagePermissionCodes = pagePermissionRule?.permissions;
  const pagePermissionGate = Boolean(pagePermissionCodes?.length);
  const unregisteredRoute =
    failClosedUnknownRoutes &&
    !matchesAdminRoutePattern('/admin', pathname) &&
    !pagePermissionRule;
  const permissionsEnabled =
    !!session?.user && (permissionGate || pagePermissionGate);
  const permissionsQuery = useUserPermissions(
    permissionsEnabled,
    permissionEndpoint
  );
  const hasRequiredPermission =
    !permissionGate ||
    (permissionsQuery.data?.hasAnyPermission(permissionCodes) ?? false);
  const hasPagePermission =
    !pagePermissionGate ||
    (permissionsQuery.data?.hasAnyPermission(pagePermissionCodes ?? []) ??
      false);

  useEffect(() => {
    if (isPending) return;

    if (!session?.user) {
      if (redirectingRef.current) return;
      redirectingRef.current = true;
      // Remember where the user was headed so sign-in can send them back.
      // pathname is already locale-free; append the live query string.
      const search =
        typeof window !== 'undefined' ? window.location.search : '';
      const hash = typeof window !== 'undefined' ? window.location.hash : '';
      const callbackUrl = `${pathname}${search}${hash}`;
      router.push(`/sign-in?callbackUrl=${encodeURIComponent(callbackUrl)}`);
      return;
    }

    if (includeMembershipGate && userInfoQuery.isPending) return;
    if (needsInvite) {
      if (!redirectingRef.current) {
        redirectingRef.current = true;
        router.push('/redeem-invite');
      }
      return;
    }

    if (!permissionGate && !pagePermissionGate) return;

    if (permissionsQuery.isPending) return;
    if (permissionsQuery.isError) return;

    if (!hasRequiredPermission || !hasPagePermission) {
      if (!redirectingRef.current) {
        redirectingRef.current = true;
        router.push(unauthorizedRedirect);
      }
    }
  }, [
    isPending,
    session,
    router,
    pathname,
    requirePermission,
    pagePermissionGate,
    unauthorizedRedirect,
    includeMembershipGate,
    userInfoQuery.isPending,
    needsInvite,
    permissionsQuery.isPending,
    permissionsQuery.isError,
    hasRequiredPermission,
    hasPagePermission,
  ]);

  if (isPending || !session?.user) {
    return <AdminShellLoadingState />;
  }

  if (includeMembershipGate && (userInfoQuery.isPending || needsInvite)) {
    return <AdminShellLoadingState />;
  }

  if ((permissionGate || pagePermissionGate) && permissionsQuery.isPending) {
    return <AdminShellLoadingState />;
  }

  if ((permissionGate || pagePermissionGate) && permissionsQuery.isError) {
    const error = permissionsQuery.error;
    if (error instanceof ApiError && error.status === 404) {
      return (
        <div className="bg-background min-h-screen p-6 lg:p-8">
          <AdminContractState
            endpoint={permissionEndpoint ?? '/api/me/permissions'}
            fields="当前用户 managementRoles: string[]、permissionCodes: string[]；teacher course_teacher 对象范围由具体管理 API 校验"
            errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN"
            onRetry={() => permissionsQuery.refetch()}
            retrying={permissionsQuery.isFetching}
          />
        </div>
      );
    }
    if (error instanceof ApiError && error.isForbidden) {
      return (
        <div className="bg-background min-h-screen p-6 lg:p-8">
          <AdminForbiddenState />
        </div>
      );
    }
    return (
      <div className="bg-background min-h-screen p-6 lg:p-8">
        <AdminErrorState
          error={error}
          onRetry={() => permissionsQuery.refetch()}
          retrying={permissionsQuery.isFetching}
        />
      </div>
    );
  }

  if (permissionGate && !hasRequiredPermission) {
    return (
      <div className="bg-background min-h-screen p-6 lg:p-8">
        <AdminForbiddenState />
      </div>
    );
  }

  if (pagePermissionGate && !hasPagePermission) {
    return (
      <div className="bg-background min-h-screen p-6 lg:p-8">
        <AdminForbiddenState />
      </div>
    );
  }

  if (unregisteredRoute) {
    return (
      <div className="bg-background min-h-screen p-6 lg:p-8">
        <AdminUnavailableRouteState pathname={pathname} />
      </div>
    );
  }

  return (
    <SidebarProvider>
      <AppSidebar
        brand={brand}
        brandHref={brandHref}
        navItems={navItems}
        footerNavItems={footerNavItems}
        permissions={permissionsQuery.data?.codes}
        footer={
          <UserMenu
            name={session.user.name || '用户'}
            email={session.user.email}
            image={session.user.image}
            profileHref={profileHref}
            labels={userMenuLabels}
          />
        }
      />
      {/* min-w-0: let the inset shrink below its content's min-content width —
          otherwise wide tables stretch the page and force horizontal scroll
          instead of scrolling inside their own overflow-x-auto wrappers */}
      <SidebarInset className="min-w-0">
        <header className="flex h-14 shrink-0 items-center gap-2">
          <div className="flex items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1" />
          </div>
          <div className="flex-1" />
          {headerExtra && (
            <div className="flex items-center gap-1 px-4">{headerExtra}</div>
          )}
        </header>
        <main className="flex-1 overflow-auto">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
