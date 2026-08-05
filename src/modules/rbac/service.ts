import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  or,
} from 'drizzle-orm';

import { REGISTERED_PERMISSION_CODES } from '@/core/auth/permissions';
import {
  isManagementRole,
  MANAGEMENT_ROLES,
  matchAnyPermission,
  matchPermission,
  ROLES,
} from '@/core/auth/rbac';
import { db } from '@/core/db';
import {
  session as authSession,
  permission,
  role,
  rolePermission,
  user,
  userRole,
} from '@/config/db/schema';
import {
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import { getUuid } from '@/lib/hash';
import { lockLastAdminInvariant } from '@/lib/postgres-invariants';

import {
  assertLastAdminProtected,
  assertPermissionCodesRegistered,
  assertRoleNameAllowed,
  assertSystemRoleDeletable,
  assertSystemRoleMutationAllowed,
  assertSystemRoleName,
} from './policy';

export { ROLES } from '@/core/auth/rbac';

type RbacError = Error & { code: string };
type RbacAudit = { actorId: string; auditContext?: AuditContext };

function rbacError(code: string, message: string): RbacError {
  const error = new Error(message) as RbacError;
  error.code = code;
  return error;
}

function roleAuditSnapshot(roleRecord: any) {
  return {
    name: roleRecord.name,
    title: roleRecord.title,
    description: roleRecord.description,
    status: roleRecord.status,
    isSystem: roleRecord.isSystem,
  };
}

function activeRoleAssignmentCondition(now = new Date()) {
  return or(isNull(userRole.expiresAt), gt(userRole.expiresAt, now));
}

async function revokeSessions(tx: any, userIds: string[]) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (ids.length === 0) return;
  await tx.delete(authSession).where(inArray(authSession.userId, ids));
}

async function getActiveAdminCount(tx: any, requireEmailVerification: boolean) {
  const conditions = [
    eq(role.name, ROLES.ADMIN),
    eq(role.isSystem, true),
    eq(role.status, 'active'),
    eq(user.isActive, true),
    activeRoleAssignmentCondition(),
  ];
  if (requireEmailVerification) {
    conditions.push(eq(user.emailVerified, true));
  }
  const [result] = await tx
    .select({ count: count() })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.id))
    .innerJoin(user, eq(userRole.userId, user.id))
    .where(and(...conditions));
  return Number(result?.count || 0);
}

async function getRoleOrThrow(tx: any, roleId: string) {
  const [result] = await tx
    .select()
    .from(role)
    .where(eq(role.id, roleId))
    .limit(1);
  if (!result) throw rbacError('ROLE_NOT_FOUND', '角色不存在');
  return result;
}

async function getUserOrThrow(tx: any, userId: string, lock = false) {
  let query = tx.select().from(user).where(eq(user.id, userId)).limit(1);
  if (lock) query = query.for('update');
  const [result] = await query;
  if (!result) throw rbacError('NOT_FOUND', '用户不存在');
  return result;
}

export async function getRoles() {
  return db()
    .select()
    .from(role)
    .where(eq(role.status, 'active'))
    .orderBy(desc(role.createdAt), asc(role.id));
}

export async function getRoleByName(name: string) {
  const [result] = await db()
    .select()
    .from(role)
    .where(eq(role.name, name))
    .limit(1);
  return result;
}

export async function createRole(
  data: {
    name: string;
    title: string;
    description?: string;
  },
  audit?: RbacAudit
) {
  const name = data.name.trim();
  const title = data.title.trim();
  if (!name || !title) {
    throw rbacError('VALIDATION_ERROR', '角色名称和展示名称不能为空');
  }
  assertRoleNameAllowed(name);

  return db().transaction(async (tx: any) => {
    const [result] = await tx
      .insert(role)
      .values({
        id: getUuid(),
        name,
        title,
        description: data.description?.trim() || null,
        status: 'active',
        isSystem: false,
      })
      .returning();

    if (audit) {
      await writeAuditLogInTransaction(tx, {
        actorId: audit.actorId,
        action: 'role.created',
        resourceType: 'role',
        resourceId: result.id,
        after: roleAuditSnapshot(result),
        auditContext: audit.auditContext,
      });
    }
    return result;
  });
}

export async function getPermissions() {
  const codes = [...REGISTERED_PERMISSION_CODES];
  if (codes.length === 0) return [];

  return db()
    .select()
    .from(permission)
    .where(inArray(permission.code, codes))
    .orderBy(asc(permission.code));
}

export async function assignPermissionsToRole(
  roleId: string,
  permissionIds: string[],
  audit?: { actorId: string; auditContext?: AuditContext }
) {
  const ids = [...new Set(permissionIds.filter(Boolean))];

  return db().transaction(async (tx: any) => {
    const targetRole = await getRoleOrThrow(tx, roleId);
    if (targetRole.status !== 'active') {
      throw rbacError('RESOURCE_IN_USE', '已删除或停用的角色不能修改权限');
    }
    if (targetRole.isSystem || isManagementRole(targetRole.name)) {
      throw rbacError('SYSTEM_ROLE_IMMUTABLE', '系统角色不可修改');
    }

    const beforePermissions = await tx
      .select({
        permissionId: rolePermission.permissionId,
        code: permission.code,
      })
      .from(rolePermission)
      .innerJoin(permission, eq(rolePermission.permissionId, permission.id))
      .where(
        and(
          eq(rolePermission.roleId, roleId),
          inArray(permission.code, [...REGISTERED_PERMISSION_CODES])
        )
      )
      .orderBy(asc(permission.code), asc(rolePermission.permissionId));

    const permissions = ids.length
      ? await tx
          .select({ id: permission.id, code: permission.code })
          .from(permission)
          .where(inArray(permission.id, ids))
      : [];
    if (permissions.length !== ids.length) {
      throw rbacError('PERMISSION_NOT_FOUND', '存在不存在的权限码记录');
    }
    assertPermissionCodesRegistered(permissions.map((item: any) => item.code));
    permissions.sort((left: any, right: any) =>
      left.code < right.code ? -1 : left.code > right.code ? 1 : 0
    );

    await tx.delete(rolePermission).where(eq(rolePermission.roleId, roleId));
    if (permissions.length > 0) {
      await tx.insert(rolePermission).values(
        permissions.map((item: any) => ({
          id: getUuid(),
          roleId,
          permissionId: item.id,
        }))
      );
    }

    const affectedUsers = await tx
      .select({ userId: userRole.userId })
      .from(userRole)
      .where(eq(userRole.roleId, roleId));
    await revokeSessions(
      tx,
      affectedUsers.map((item: any) => item.userId)
    );

    if (audit) {
      await writeAuditLogInTransaction(tx, {
        actorId: audit.actorId,
        action: 'role.permissions_changed',
        resourceType: 'role',
        resourceId: roleId,
        before: {
          permissionIds: beforePermissions.map(
            (item: any) => item.permissionId
          ),
        },
        after: {
          permissionIds: permissions.map((item: any) => item.id),
        },
        auditContext: audit.auditContext,
      });
    }

    return permissions;
  });
}

export async function assignRoleToUser(
  userId: string,
  roleId: string,
  expiresAt?: Date
) {
  return db().transaction(async (tx: any) => {
    await getUserOrThrow(tx, userId);
    const targetRole = await getRoleOrThrow(tx, roleId);
    if (targetRole.status !== 'active') {
      throw rbacError('RESOURCE_IN_USE', '已删除或停用的角色不能分配');
    }
    if (targetRole.isSystem) assertSystemRoleName(targetRole.name);

    const [existing] = await tx
      .select()
      .from(userRole)
      .where(and(eq(userRole.userId, userId), eq(userRole.roleId, roleId)))
      .limit(1);
    if (existing) return existing;

    const id = getUuid();
    await tx.insert(userRole).values({
      id,
      userId,
      roleId,
      expiresAt: expiresAt || null,
    });
    await revokeSessions(tx, [userId]);

    const [result] = await tx
      .select()
      .from(userRole)
      .where(eq(userRole.id, id))
      .limit(1);
    return result;
  });
}

export async function removeRoleFromUser(
  userId: string,
  roleId: string,
  requireEmailVerification: boolean
) {
  return db().transaction(async (tx: any) => {
    await lockLastAdminInvariant(tx);
    const [assignment] = await tx
      .select({
        id: userRole.id,
        roleName: role.name,
        roleIsSystem: role.isSystem,
        userIsActive: user.isActive,
        userEmailVerified: user.emailVerified,
      })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.id))
      .innerJoin(user, eq(userRole.userId, user.id))
      .where(and(eq(userRole.userId, userId), eq(userRole.roleId, roleId)))
      .limit(1);
    if (!assignment) return false;

    const removesActiveAdmin =
      assignment.roleName === ROLES.ADMIN &&
      assignment.roleIsSystem &&
      assignment.userIsActive &&
      (!requireEmailVerification || assignment.userEmailVerified);
    if (removesActiveAdmin) {
      const activeAdminCount = await getActiveAdminCount(
        tx,
        requireEmailVerification
      );
      assertLastAdminProtected(activeAdminCount, true);
    }

    await tx.delete(userRole).where(eq(userRole.id, assignment.id));
    await revokeSessions(tx, [userId]);
    return true;
  });
}

export async function updateRole(
  id: string,
  data: { name?: string; title?: string; description?: string },
  audit?: RbacAudit
) {
  return db().transaction(async (tx: any) => {
    const targetRole = await getRoleOrThrow(tx, id);
    assertSystemRoleMutationAllowed(targetRole, data);

    const nextName = data.name?.trim();
    if (nextName !== undefined && nextName !== targetRole.name) {
      assertRoleNameAllowed(nextName);
    }
    const update = {
      ...(nextName === undefined ? {} : { name: nextName }),
      ...(data.title === undefined ? {} : { title: data.title.trim() }),
      ...(data.description === undefined
        ? {}
        : { description: data.description.trim() || null }),
    };
    if (
      Object.keys(update).length === 0 ||
      !Object.entries(update).some(([key, value]) => targetRole[key] !== value)
    ) {
      return targetRole;
    }

    const [result] = await tx
      .update(role)
      .set(update)
      .where(eq(role.id, id))
      .returning();
    if (audit) {
      await writeAuditLogInTransaction(tx, {
        actorId: audit.actorId,
        action: 'role.updated',
        resourceType: 'role',
        resourceId: id,
        before: roleAuditSnapshot(targetRole),
        after: roleAuditSnapshot(result),
        auditContext: audit.auditContext,
      });
    }
    return result;
  });
}

export async function deleteRole(id: string, audit?: RbacAudit) {
  return db().transaction(async (tx: any) => {
    const targetRole = await getRoleOrThrow(tx, id);
    assertSystemRoleDeletable(targetRole);

    const affectedUsers = await tx
      .select({ userId: userRole.userId })
      .from(userRole)
      .where(eq(userRole.roleId, id));
    await tx.update(role).set({ status: 'deleted' }).where(eq(role.id, id));
    await revokeSessions(
      tx,
      affectedUsers.map((item: any) => item.userId)
    );
    if (audit) {
      await writeAuditLogInTransaction(tx, {
        actorId: audit.actorId,
        action: 'role.deleted',
        resourceType: 'role',
        resourceId: id,
        before: roleAuditSnapshot(targetRole),
        after: roleAuditSnapshot({ ...targetRole, status: 'deleted' }),
        auditContext: audit.auditContext,
      });
    }
    return true;
  });
}

export async function getRolePermissions(roleId: string) {
  const [targetRole] = await db()
    .select({ id: role.id })
    .from(role)
    .where(eq(role.id, roleId))
    .limit(1);
  if (!targetRole) throw rbacError('ROLE_NOT_FOUND', '角色不存在');

  const rows = (await db()
    .select({ permissionId: rolePermission.permissionId })
    .from(rolePermission)
    .innerJoin(permission, eq(rolePermission.permissionId, permission.id))
    .where(
      and(
        eq(rolePermission.roleId, roleId),
        inArray(permission.code, [...REGISTERED_PERMISSION_CODES])
      )
    )
    .orderBy(asc(permission.code), asc(rolePermission.permissionId))) as Array<{
    permissionId: string;
  }>;

  return {
    roleId,
    permissionIds: rows.map((row) => row.permissionId),
  };
}

export async function getUserRoles(userId: string) {
  return db()
    .select({
      id: userRole.id,
      roleId: userRole.roleId,
      expiresAt: userRole.expiresAt,
      roleName: role.name,
      roleTitle: role.title,
    })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.id))
    .where(
      and(
        eq(userRole.userId, userId),
        eq(role.status, 'active'),
        activeRoleAssignmentCondition()
      )
    )
    .orderBy(asc(role.name), asc(role.id));
}

export async function getUserPermissionCodes(
  userId: string
): Promise<string[]> {
  const now = new Date();
  const perms = (await db()
    .select({ code: permission.code })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.id))
    .innerJoin(rolePermission, eq(rolePermission.roleId, userRole.roleId))
    .innerJoin(permission, eq(rolePermission.permissionId, permission.id))
    .innerJoin(user, eq(userRole.userId, user.id))
    .where(
      and(
        eq(userRole.userId, userId),
        eq(user.isActive, true),
        eq(role.status, 'active'),
        activeRoleAssignmentCondition(now),
        inArray(permission.code, [...REGISTERED_PERMISSION_CODES])
      )
    )) as Array<{ code: string }>;

  return [...new Set<string>(perms.map((item) => item.code))].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );
}

export async function getCurrentUserPermissions(userId: string): Promise<{
  managementRoles: string[];
  permissionCodes: string[];
}> {
  const now = new Date();
  const activeRoles = (await db()
    .select({
      roleName: role.name,
      isSystem: role.isSystem,
    })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.id))
    .innerJoin(user, eq(userRole.userId, user.id))
    .where(
      and(
        eq(userRole.userId, userId),
        eq(user.isActive, true),
        eq(role.status, 'active'),
        activeRoleAssignmentCondition(now)
      )
    )) as Array<{ roleName: string; isSystem: boolean }>;

  const managementRoles = [
    MANAGEMENT_ROLES.ADMIN,
    MANAGEMENT_ROLES.TEACHER,
  ].filter((name) =>
    activeRoles.some(
      (assignment) => assignment.isSystem && assignment.roleName === name
    )
  );
  if (managementRoles.length === 0) {
    return { managementRoles: [], permissionCodes: [] };
  }

  const permissionRows = (await db()
    .select({ code: permission.code })
    .from(userRole)
    .innerJoin(role, eq(role.id, userRole.roleId))
    .innerJoin(rolePermission, eq(rolePermission.roleId, userRole.roleId))
    .innerJoin(permission, eq(permission.id, rolePermission.permissionId))
    .innerJoin(user, eq(user.id, userRole.userId))
    .where(
      and(
        eq(userRole.userId, userId),
        eq(user.isActive, true),
        eq(role.status, 'active'),
        activeRoleAssignmentCondition(now),
        inArray(permission.code, [...REGISTERED_PERMISSION_CODES])
      )
    )) as Array<{ code: string }>;

  return {
    managementRoles,
    permissionCodes: [...new Set(permissionRows.map((item) => item.code))].sort(
      (a, b) => (a < b ? -1 : a > b ? 1 : 0)
    ),
  };
}

export async function hasPermission(
  userId: string,
  permissionCode: string
): Promise<boolean> {
  const codes = await getUserPermissionCodes(userId);
  return matchPermission(permissionCode, codes);
}

export async function hasAnyPermission(
  userId: string,
  permissionCodes: string[]
): Promise<boolean> {
  const codes = await getUserPermissionCodes(userId);
  return matchAnyPermission(permissionCodes, codes);
}

export async function replaceUserRoles(
  userId: string,
  roleIds: string[],
  requireEmailVerification: boolean,
  audit?: RbacAudit,
  expectedRoleIds?: string[]
) {
  const ids = [...new Set(roleIds.filter(Boolean))];
  const expectedIds =
    expectedRoleIds === undefined
      ? undefined
      : [...new Set(expectedRoleIds.filter(Boolean))];

  return db().transaction(async (tx: any) => {
    await lockLastAdminInvariant(tx);
    const targetUser = await getUserOrThrow(tx, userId, true);
    const targetRoles = ids.length
      ? await tx
          .select()
          .from(role)
          .where(and(inArray(role.id, ids), eq(role.status, 'active')))
      : [];

    if (targetRoles.length !== ids.length) {
      throw rbacError('ROLE_NOT_FOUND', '存在不存在或已停用的角色');
    }
    for (const targetRole of targetRoles) {
      if (targetRole.isSystem) assertSystemRoleName(targetRole.name);
    }

    const existingAssignments = await tx
      .select({
        id: userRole.id,
        roleId: userRole.roleId,
        roleName: role.name,
      })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.id))
      .where(eq(userRole.userId, userId));

    if (expectedIds !== undefined) {
      const observedAssignments = await tx
        .select({ roleId: userRole.roleId })
        .from(userRole)
        .innerJoin(role, eq(userRole.roleId, role.id))
        .where(
          and(
            eq(userRole.userId, userId),
            eq(role.status, 'active'),
            activeRoleAssignmentCondition()
          )
        );
      const observedIds = [
        ...new Set(
          observedAssignments.map((assignment: any) => assignment.roleId)
        ),
      ].sort();
      const expectedSorted = [...expectedIds].sort();
      if (
        observedIds.length !== expectedSorted.length ||
        observedIds.some((roleId, index) => roleId !== expectedSorted[index])
      ) {
        throw rbacError(
          'VERSION_CONFLICT',
          '用户角色已被其他操作修改，请重新加载后再试'
        );
      }
    }

    const nextIds = new Set(ids);
    const removed = existingAssignments.filter(
      (assignment: any) => !nextIds.has(assignment.roleId)
    );
    const removesActiveAdmin =
      targetUser.isActive &&
      (!requireEmailVerification || targetUser.emailVerified) &&
      removed.some((assignment: any) => assignment.roleName === ROLES.ADMIN);
    if (removesActiveAdmin) {
      const activeAdminCount = await getActiveAdminCount(
        tx,
        requireEmailVerification
      );
      assertLastAdminProtected(activeAdminCount, true);
    }

    if (removed.length > 0) {
      await tx.delete(userRole).where(
        inArray(
          userRole.id,
          removed.map((assignment: any) => assignment.id)
        )
      );
    }

    const existingIds = new Set(
      existingAssignments.map((assignment: any) => assignment.roleId)
    );
    const added = ids.filter((roleId) => !existingIds.has(roleId));
    if (added.length > 0) {
      await tx.insert(userRole).values(
        added.map((roleId) => ({
          id: getUuid(),
          userId,
          roleId,
          expiresAt: null,
        }))
      );
    }

    const changed = removed.length > 0 || added.length > 0;
    if (changed) {
      await revokeSessions(tx, [userId]);
      if (audit) {
        await writeAuditLogInTransaction(tx, {
          actorId: audit.actorId,
          action: 'user.roles_changed',
          resourceType: 'user',
          resourceId: userId,
          before: {
            roleIds: existingAssignments
              .map((assignment: any) => assignment.roleId)
              .sort(),
          },
          after: { roleIds: [...ids].sort() },
          auditContext: audit.auditContext,
        });
      }
    }

    return { changed };
  });
}

export async function countUsersWithRole(roleId: string) {
  const [result] = await db()
    .select({ count: count() })
    .from(userRole)
    .where(eq(userRole.roleId, roleId));
  return Number(result?.count || 0);
}
