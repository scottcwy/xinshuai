import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  like,
  or,
  type SQL,
} from 'drizzle-orm';

import { ROLES } from '@/core/auth/rbac';
import { db } from '@/core/db';
import {
  session as authSession,
  role,
  user,
  userRole,
} from '@/config/db/schema';
import {
  requestAuditContext,
  writeAuditLogInTransaction,
} from '@/modules/audit/service';
import { lockLastAdminInvariant } from '@/lib/postgres-invariants';

type UserServiceError = Error & { code: string };

function userError(code: string, message: string): UserServiceError {
  const error = new Error(message) as UserServiceError;
  error.code = code;
  return error;
}

export type AdminUserRole = {
  roleId: string;
  roleName: string;
  roleTitle: string;
  expiresAt: Date | null;
};

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isActive: boolean;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
  roles: AdminUserRole[];
};

export type ListUsersInput = {
  page: number;
  pageSize: number;
  search?: string;
  isActive?: boolean;
  emailVerified?: boolean;
  roleId?: string;
};

type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isActive: boolean;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function activeRoleAssignmentCondition(now = new Date()) {
  return or(isNull(userRole.expiresAt), gt(userRole.expiresAt, now));
}

function toAdminUser(row: any, roles: AdminUserRole[]): AdminUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    isActive: row.isActive,
    image: row.image ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    roles,
  };
}

async function loadRolesForUsers(executor: any, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, AdminUserRole[]>();

  const rows = await executor
    .select({
      userId: userRole.userId,
      roleId: userRole.roleId,
      roleName: role.name,
      roleTitle: role.title,
      expiresAt: userRole.expiresAt,
    })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.id))
    .where(
      and(
        inArray(userRole.userId, userIds),
        eq(role.status, 'active'),
        activeRoleAssignmentCondition()
      )
    )
    .orderBy(asc(userRole.userId), asc(role.name), asc(role.id));

  const byUser = new Map<string, AdminUserRole[]>();
  for (const row of rows as Array<AdminUserRole & { userId: string }>) {
    const current = byUser.get(row.userId) || [];
    current.push({
      roleId: row.roleId,
      roleName: row.roleName,
      roleTitle: row.roleTitle,
      expiresAt: row.expiresAt,
    });
    byUser.set(row.userId, current);
  }
  return byUser;
}

async function getAdminUserFromExecutor(executor: any, userId: string) {
  const [row] = await executor
    .select()
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  if (!row) throw userError('USER_NOT_FOUND', '用户不存在');

  const roles = await loadRolesForUsers(executor, [userId]);
  return toAdminUser(row, roles.get(userId) || []);
}

export async function getAdminUser(userId: string) {
  return getAdminUserFromExecutor(db(), userId);
}

export async function listAdminUsers(input: ListUsersInput) {
  const database = db();
  const now = new Date();
  const conditions: SQL[] = [];

  if (input.search) {
    const search = input.search.trim();
    conditions.push(
      or(like(user.name, `%${search}%`), like(user.email, `%${search}%`))!
    );
  }
  if (input.isActive !== undefined) {
    conditions.push(eq(user.isActive, input.isActive));
  }
  if (input.emailVerified !== undefined) {
    conditions.push(eq(user.emailVerified, input.emailVerified));
  }

  if (input.roleId) {
    const roleUsers = (await database
      .select({ userId: userRole.userId })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.id))
      .where(
        and(
          eq(userRole.roleId, input.roleId),
          eq(role.status, 'active'),
          activeRoleAssignmentCondition(now)
        )
      )) as Array<{ userId: string }>;
    const roleUserIds: string[] = [
      ...new Set(roleUsers.map((row: { userId: string }) => row.userId)),
    ];
    if (roleUserIds.length === 0) return { items: [], total: 0 };
    conditions.push(inArray(user.id, roleUserIds));
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const [totalResult] = await database
    .select({ count: count() })
    .from(user)
    .where(where);
  const rows = (await database
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      isActive: user.isActive,
      image: user.image,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    })
    .from(user)
    .where(where)
    .orderBy(desc(user.createdAt), desc(user.id))
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize)) as AdminUserRow[];

  const rolesByUser = await loadRolesForUsers(
    database,
    rows.map((row) => row.id)
  );
  return {
    items: rows.map((row) => toAdminUser(row, rolesByUser.get(row.id) || [])),
    total: Number(totalResult?.count || 0),
  };
}

export async function updateUserStatus(input: {
  actorId: string;
  userId: string;
  isActive: boolean;
  requireEmailVerification: boolean;
  request: Request;
}) {
  return db().transaction(async (tx: any) => {
    await lockLastAdminInvariant(tx);
    const [observed] = await tx
      .select()
      .from(user)
      .where(eq(user.id, input.userId))
      .limit(1);
    if (!observed) throw userError('USER_NOT_FOUND', '用户不存在');

    if (observed.isActive === input.isActive) {
      return getAdminUserFromExecutor(tx, input.userId);
    }

    const activeAdminConditions = [
      eq(role.name, ROLES.ADMIN),
      eq(role.isSystem, true),
      eq(role.status, 'active'),
      eq(user.isActive, true),
      activeRoleAssignmentCondition(),
    ];
    if (input.requireEmailVerification) {
      activeAdminConditions.push(eq(user.emailVerified, true));
    }

    const activeAdminAssignments = await tx
      .select({
        assignmentId: userRole.id,
        userId: userRole.userId,
      })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.id))
      .innerJoin(user, eq(userRole.userId, user.id))
      .where(and(...activeAdminConditions))
      .orderBy(asc(userRole.userId), asc(userRole.id))
      .for('update');

    const [target] = await tx
      .select()
      .from(user)
      .where(eq(user.id, input.userId))
      .limit(1)
      .for('update');
    if (!target) throw userError('USER_NOT_FOUND', '用户不存在');

    if (target.isActive === input.isActive) {
      return getAdminUserFromExecutor(tx, input.userId);
    }
    if (input.actorId === input.userId && !input.isActive) {
      throw userError('SELF_DEACTIVATION_FORBIDDEN', '不能禁用当前登录管理员');
    }

    const targetIsActiveAdmin = activeAdminAssignments.some(
      (assignment: { userId: string }) => assignment.userId === input.userId
    );
    if (
      !input.isActive &&
      targetIsActiveAdmin &&
      activeAdminAssignments.length <= 1
    ) {
      throw userError('LAST_ADMIN_REQUIRED', '系统必须保留至少一名有效管理员');
    }

    await tx
      .update(user)
      .set({ isActive: input.isActive })
      .where(eq(user.id, input.userId));
    await tx.delete(authSession).where(eq(authSession.userId, input.userId));
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'user.status_changed',
      resourceType: 'user',
      resourceId: input.userId,
      before: { isActive: target.isActive },
      after: { isActive: input.isActive },
      auditContext: requestAuditContext(input.request),
    });

    return getAdminUserFromExecutor(tx, input.userId);
  });
}
