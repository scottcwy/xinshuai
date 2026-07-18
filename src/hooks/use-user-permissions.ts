import { useQuery } from '@tanstack/react-query';

import {
  matchAllPermissions,
  matchAnyPermission,
  matchPermission,
} from '@/core/auth/rbac';
import { apiGet } from '@/lib/api-client';

export { matchPermission, matchAnyPermission, matchAllPermissions };

export interface UserPermissions {
  isAdmin?: boolean;
  permissions?: string[];
}

export interface ResolvedPermissions {
  /** The permission codes returned by the permission API. */
  codes: string[];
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
  const codes = Array.isArray(raw.permissions) ? raw.permissions : [];

  return {
    codes,
    isAdmin: raw.isAdmin === true || matchPermission('admin.*', codes),
    hasPermission: (code: string) => matchPermission(code, codes),
    hasAnyPermission: (cs: string[]) => matchAnyPermission(cs, codes),
    hasAllPermissions: (cs: string[]) => matchAllPermissions(cs, codes),
  };
}

/**
 * Current user's permission summary. The endpoint remains a compatibility
 * adapter until the Dashboard-specific current-user permission endpoint is
 * implemented by the backend.
 */
export function useUserPermissions(
  enabled = true,
  endpoint = '/api/user/permissions'
) {
  return useQuery({
    queryKey: ['user-permissions', endpoint],
    queryFn: () => apiGet<UserPermissions>(endpoint),
    staleTime: 5 * 60_000,
    enabled,
    select: resolvePermissions,
  });
}
