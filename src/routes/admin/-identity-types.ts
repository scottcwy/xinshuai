type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};
}

function valueOf(input: UnknownRecord, camel: string, snake: string) {
  return input[camel] ?? input[snake];
}

function stringValue(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function nullableString(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function optionalString(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function booleanValue(value: unknown, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

export interface AdminUserRole {
  roleId: string;
  roleName: string;
  roleTitle: string;
  expiresAt: string | null;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isActive: boolean;
  image: string | null;
  createdAt: string;
  updatedAt: string;
  roles: AdminUserRole[];
}

export interface AdminRole {
  id: string;
  name: string;
  title: string;
  description: string | null;
  status: string;
  isSystem: boolean;
  permissionIds: string[];
}

export interface AdminPermission {
  id?: string;
  code: string;
  resource: string;
  action: string;
  title: string;
  description?: string;
}

export interface AdminRolePermissions {
  roleId: string;
  permissionIds: string[];
}

export function normalizeAdminUserRole(input: unknown): AdminUserRole {
  const item = record(input);
  return {
    roleId: stringValue(valueOf(item, 'roleId', 'role_id')),
    roleName: stringValue(valueOf(item, 'roleName', 'role_name')),
    roleTitle: stringValue(valueOf(item, 'roleTitle', 'role_title')),
    expiresAt: nullableString(valueOf(item, 'expiresAt', 'expires_at')),
  };
}

export function normalizeAdminUser(input: unknown): AdminUser {
  const item = record(input);
  const roles = Array.isArray(item.roles)
    ? item.roles.map(normalizeAdminUserRole)
    : [];
  return {
    id: stringValue(item.id),
    name: stringValue(item.name),
    email: stringValue(item.email),
    emailVerified: booleanValue(
      valueOf(item, 'emailVerified', 'email_verified')
    ),
    isActive: booleanValue(valueOf(item, 'isActive', 'is_active')),
    image: nullableString(item.image),
    createdAt: stringValue(valueOf(item, 'createdAt', 'created_at')),
    updatedAt: stringValue(valueOf(item, 'updatedAt', 'updated_at')),
    roles,
  };
}

export function normalizeAdminRole(input: unknown): AdminRole {
  const item = record(input);
  const permissionIds = Array.isArray(
    valueOf(item, 'permissionIds', 'permission_ids')
  )
    ? (valueOf(item, 'permissionIds', 'permission_ids') as unknown[]).filter(
        (id): id is string => typeof id === 'string'
      )
    : [];
  return {
    id: stringValue(item.id),
    name: stringValue(item.name),
    title: stringValue(item.title),
    description: nullableString(item.description),
    status: stringValue(item.status),
    isSystem: booleanValue(valueOf(item, 'isSystem', 'is_system')),
    permissionIds,
  };
}

export function normalizeAdminPermission(input: unknown): AdminPermission {
  const item = record(input);
  return {
    id: optionalString(item.id),
    code: stringValue(item.code),
    resource: stringValue(item.resource),
    action: stringValue(item.action),
    title: stringValue(item.title),
    description: optionalString(item.description),
  };
}

export function normalizeAdminRolePermissions(
  input: unknown
): AdminRolePermissions {
  const item = record(input);
  const permissionIds = valueOf(item, 'permissionIds', 'permission_ids');
  return {
    roleId: stringValue(valueOf(item, 'roleId', 'role_id')),
    permissionIds: Array.isArray(permissionIds)
      ? permissionIds.filter((id): id is string => typeof id === 'string')
      : [],
  };
}
