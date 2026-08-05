import { useQuery } from '@tanstack/react-query';

import { useSession } from '@/core/auth/client';
import {
  matchAllPermissions,
  matchAnyPermission,
  matchPermission,
} from '@/core/auth/rbac';
import { apiGet } from '@/lib/api-client';

export { matchPermission, matchAnyPermission, matchAllPermissions };

export interface UserPermissions {
  managementRoles?: string[];
  permissionCodes?: string[];
}

export interface ResolvedPermissions {
  /** The permission codes returned by the permission API. */
  codes: string[];
  /** The active management roles returned by the permission API. */
  managementRoles: string[];
  /** True when the current user has the active teacher management role. */
  hasManagementRole: (role: string) => boolean;
  /** Legacy convenience for non-Dashboard callers. */
  isAdmin: boolean;
  /** Match a single permission code with wildcard semantics (core/auth/rbac). */
  hasPermission: (code: string) => boolean;
  /** Match any of the given permission codes. */
  hasAnyPermission: (codes: string[]) => boolean;
  /** Match all of the given permission codes. */
  hasAllPermissions: (codes: string[]) => boolean;
}

export function resolvePermissions(raw: UserPermissions): ResolvedPermissions {
  const codes = Array.isArray(raw.permissionCodes) ? raw.permissionCodes : [];
  const managementRoles = Array.isArray(raw.managementRoles)
    ? raw.managementRoles.filter(
        (role): role is string => typeof role === 'string'
      )
    : [];

  return {
    codes,
    managementRoles,
    hasManagementRole: (role: string) => managementRoles.includes(role),
    isAdmin: matchPermission('admin.access', codes),
    hasPermission: (code: string) => matchPermission(code, codes),
    hasAnyPermission: (cs: string[]) => matchAnyPermission(cs, codes),
    hasAllPermissions: (cs: string[]) => matchAllPermissions(cs, codes),
  };
}

/**
 * Current user's effective permission projection. This is the only current-user
 * permission endpoint; management data continues to use /api/admin/*.
 */
export function useUserPermissions(
  enabled = true,
  endpoint = '/api/me/permissions'
) {
  const { data: session, isPending: sessionPending } = useSession();
  const userId = session?.user?.id;

  return useQuery({
    queryKey: ['user-permissions', userId, endpoint],
    queryFn: () => apiGet<UserPermissions>(endpoint),
    staleTime: 5 * 60_000,
    retry: false,
    enabled: enabled && !sessionPending && Boolean(userId),
    select: resolvePermissions,
  });
}
