import { matchPermission } from '@/core/auth/rbac';

export interface PermissionedNavSubItem {
  href: string;
  label: string;
  requirePermission?: string;
  newTab?: boolean;
}

export interface PermissionedNavItem {
  href: string;
  label: string;
  requirePermission?: string;
  items?: PermissionedNavSubItem[];
}

export function filterNavItems<T extends PermissionedNavItem>(
  items: T[],
  permissions?: string[]
): T[] {
  if (!permissions) return items;

  return items.flatMap((item) => {
    if (
      item.requirePermission &&
      !matchPermission(item.requirePermission, permissions)
    ) {
      return [];
    }

    if (!item.items) return [item];

    const visibleItems = item.items.filter(
      (subItem) =>
        !subItem.requirePermission ||
        matchPermission(subItem.requirePermission, permissions)
    );

    if (visibleItems.length === 0) return [];
    if (visibleItems.length === item.items.length) return [item];

    return [{ ...item, items: visibleItems } as T];
  });
}
