import { REGISTERED_PERMISSION_CODES } from '@/core/auth/permissions';
import { isManagementRole, MANAGEMENT_ROLES } from '@/core/auth/rbac';

type PolicyError = Error & { code: string };

function policyError(code: string, message: string): PolicyError {
  const error = new Error(message) as PolicyError;
  error.code = code;
  return error;
}

export function assertRoleNameAllowed(name: string) {
  if (isManagementRole(name)) {
    throw policyError(
      'RESERVED_ROLE_NAME',
      `系统角色名称 ${name} 只能由初始化代码注册`
    );
  }
}

export function assertSystemRoleMutationAllowed(
  role: { isSystem: boolean; name: string },
  data: { name?: string }
) {
  if (role.isSystem && data.name !== undefined && data.name !== role.name) {
    throw policyError('SYSTEM_ROLE_NAME_IMMUTABLE', '系统角色内部名称不可修改');
  }
}

export function assertSystemRoleDeletable(role: {
  isSystem: boolean;
  name: string;
}) {
  if (role.isSystem || isManagementRole(role.name)) {
    throw policyError('SYSTEM_ROLE_IMMUTABLE', '系统角色不可删除');
  }
}

export function assertLastAdminProtected(
  activeAdminCount: number,
  removesAdmin: boolean
) {
  if (removesAdmin && activeAdminCount <= 1) {
    throw policyError('LAST_ADMIN_REQUIRED', '系统必须保留至少一名有效管理员');
  }
}

export function assertPermissionCodesRegistered(codes: string[]) {
  const unknown = codes.find((code) => !REGISTERED_PERMISSION_CODES.has(code));
  if (unknown) {
    throw policyError(
      'PERMISSION_NOT_REGISTERED',
      `权限码 ${unknown} 未在代码注册表中定义`
    );
  }
}

export function assertSystemRoleName(name: string) {
  if (!isManagementRole(name)) {
    throw policyError(
      'INVALID_SYSTEM_ROLE',
      `${name} 不是受支持的系统角色名称；仅允许 ${MANAGEMENT_ROLES.ADMIN}/${MANAGEMENT_ROLES.TEACHER}`
    );
  }
}
