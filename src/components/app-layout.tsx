'use client';

import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useSession } from '@/core/auth/client';
import { usePathname, useRouter } from '@/core/i18n/navigation';
import { ApiError, apiGet } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminContractState,
  AdminErrorState,
  AdminForbiddenState,
} from '@/components/admin/admin-state';
import { AppSidebar, type NavItem } from '@/components/app-sidebar';
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { UserMenu } from '@/components/user-menu';

export interface AdminRoutePermissionRule {
  href: string;
  permissions: string[];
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
  permissionEndpoint,
  includeMembershipGate = true,
  unauthorizedRedirect = '/settings',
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
  permissionEndpoint?: string;
  includeMembershipGate?: boolean;
  unauthorizedRedirect?: string;
}) {
  const { data: session, isPending } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  // Guard against a double redirect: useLocation() flips to "/sign-in" the moment
  // we navigate (while this layout is still mounted), which would otherwise re-fire
  // the effect and overwrite callbackUrl with the sign-in path itself.
  const redirectingRef = useRef(false);

  const userInfoQuery = useQuery({
    queryKey: ['user-info'],
    queryFn: () => apiGet<{ needsInvite?: boolean }>('/api/user/info'),
    staleTime: 60_000,
    enabled: includeMembershipGate && !!session?.user,
  });
  const needsInvite =
    includeMembershipGate && userInfoQuery.data?.needsInvite === true;
  const permissionCodes =
    requiredPermissions ?? (requirePermission ? [requirePermission] : []);
  const permissionGate = permissionCodes.length > 0;
  const pagePermissionRule = routePermissions?.find(
    (rule) =>
      pathname === rule.href ||
      (rule.href !== '/admin' && pathname.startsWith(`${rule.href}/`))
  );
  const pagePermissionCodes = pagePermissionRule?.permissions;
  const pagePermissionGate = Boolean(pagePermissionCodes?.length);
  const permissionsEnabled = !!session?.user && permissionGate;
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
      const callbackUrl = `${pathname}${search}`;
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

    if (!permissionGate) return;

    if (permissionsQuery.isError) {
      const error = permissionsQuery.error;
      if (error instanceof ApiError && error.isUnauthorized) {
        redirectingRef.current = true;
        router.push(`/sign-in?callbackUrl=${encodeURIComponent(pathname)}`);
      }
      return;
    }

    if (permissionsQuery.isPending) return;

    if (!hasRequiredPermission) {
      router.push(unauthorizedRedirect);
    }
  }, [
    isPending,
    session,
    router,
    pathname,
    requirePermission,
    unauthorizedRedirect,
    includeMembershipGate,
    userInfoQuery.isPending,
    needsInvite,
    permissionsQuery.isPending,
    permissionsQuery.isError,
    hasRequiredPermission,
  ]);

  if (isPending || !session?.user) {
    return (
      <div className="bg-background flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-3">
          <div className="bg-muted h-2 w-24 animate-pulse rounded" />
          <div className="bg-muted h-8 w-48 animate-pulse rounded" />
          <div className="bg-muted h-4 w-full animate-pulse rounded" />
        </div>
      </div>
    );
  }

  if (includeMembershipGate && (userInfoQuery.isPending || needsInvite)) {
    return (
      <div className="bg-background flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-3">
          <div className="bg-muted h-2 w-24 animate-pulse rounded" />
          <div className="bg-muted h-8 w-48 animate-pulse rounded" />
          <div className="bg-muted h-4 w-full animate-pulse rounded" />
        </div>
      </div>
    );
  }

  if (permissionGate && permissionsQuery.isPending) {
    return (
      <div className="bg-background flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-3">
          <div className="bg-muted h-2 w-24 animate-pulse rounded" />
          <div className="bg-muted h-8 w-48 animate-pulse rounded" />
          <div className="bg-muted h-4 w-full animate-pulse rounded" />
        </div>
      </div>
    );
  }

  if (permissionGate && permissionsQuery.isError) {
    const error = permissionsQuery.error;
    if (error instanceof ApiError && error.status === 404) {
      return (
        <div className="bg-background min-h-screen p-6 lg:p-8">
          <AdminContractState
            endpoint={permissionEndpoint ?? '/api/admin/me/permissions'}
            fields="permissions: string[]"
            errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN"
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
            name={session.user.name || 'User'}
            email={session.user.email}
            image={session.user.image}
            profileHref={profileHref}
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
