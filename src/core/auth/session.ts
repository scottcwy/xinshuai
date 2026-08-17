import { and, eq } from 'drizzle-orm';

import { getAuth } from '@/core/auth';
import { ROLES } from '@/core/auth/rbac';
import { db } from '@/core/db';
import { user } from '@/config/db/schema';
import {
  getAuthConfigs,
  isEmailVerificationEnabled,
} from '@/modules/config/service';
import {
  getChapterCourseId,
  getLessonCourseId,
} from '@/modules/courses/content-service';
import { hasManagedCoursePermission } from '@/modules/courses/service';
import {
  getUserRoles,
  hasAnyPermission,
  hasPermission,
} from '@/modules/rbac/service';

export type AuthError = Error & { code: string };

function authError(code: string, message: string): AuthError {
  const error = new Error(message) as AuthError;
  error.code = code;
  return error;
}

/** Resolve only the authenticated user id from a request (no extra DB checks). */
export async function getSessionUserId(
  request: Request
): Promise<string | null> {
  const configs = await getAuthConfigs();
  const session = await getAuth(configs).api.getSession({
    headers: request.headers,
  });
  return session?.user?.id ?? null;
}

export async function requireActiveSessionUser(request: Request) {
  const configs = await getAuthConfigs();
  const requireEmailVerification = isEmailVerificationEnabled(configs);
  const session = await getAuth(configs).api.getSession({
    headers: request.headers,
  });
  const userId = session?.user?.id;
  if (!userId) throw authError('UNAUTHORIZED', '请先登录');

  const conditions = [eq(user.id, userId), eq(user.isActive, true)];
  if (requireEmailVerification) {
    conditions.push(eq(user.emailVerified, true));
  }

  const [currentUser] = await db()
    .select()
    .from(user)
    .where(and(...conditions))
    .limit(1);

  if (!currentUser) throw authError('UNAUTHORIZED', '登录已失效');
  return { session, user: currentUser, requireEmailVerification };
}

export async function requireManagementRole(request: Request) {
  const current = await requireActiveSessionUser(request);
  const roles = await getUserRoles(current.user.id);
  const hasManagementRole = roles.some(
    (role: { roleName: string }) =>
      role.roleName === ROLES.ADMIN || role.roleName === ROLES.TEACHER
  );
  if (!hasManagementRole) {
    throw authError('FORBIDDEN', '无权进入管理后台');
  }
  return current;
}

export async function requirePermission(
  request: Request,
  permissionCode: string
) {
  const current = await requireManagementRole(request);
  if (!(await hasPermission(current.user.id, permissionCode))) {
    throw authError('FORBIDDEN', '无权执行此操作');
  }
  return current;
}

export async function requireAnyPermission(
  request: Request,
  permissionCodes: string[]
) {
  const current = await requireManagementRole(request);
  if (!(await hasAnyPermission(current.user.id, permissionCodes))) {
    throw authError('FORBIDDEN', '无权执行此操作');
  }
  return current;
}

export async function requireCoursePermission(
  request: Request,
  courseId: string,
  permissionCode: string
) {
  const current = await requireActiveSessionUser(request);
  if (
    !(await hasManagedCoursePermission(
      current.user.id,
      courseId,
      permissionCode
    ))
  ) {
    throw authError('FORBIDDEN', '无权访问该课程');
  }
  return current;
}

export async function requireChapterPermission(
  request: Request,
  chapterId: string,
  permissionCode: string
) {
  const current = await requireActiveSessionUser(request);
  const courseId = await getChapterCourseId(chapterId);
  if (
    !(await hasManagedCoursePermission(
      current.user.id,
      courseId,
      permissionCode
    ))
  ) {
    throw authError('FORBIDDEN', '无权访问该课程');
  }
  return { ...current, courseId };
}

export async function requireLessonPermission(
  request: Request,
  lessonId: string,
  permissionCode: string
) {
  const current = await requireActiveSessionUser(request);
  const courseId = await getLessonCourseId(lessonId);
  if (
    !(await hasManagedCoursePermission(
      current.user.id,
      courseId,
      permissionCode
    ))
  ) {
    throw authError('FORBIDDEN', '无权访问该课程');
  }
  return { ...current, courseId };
}

export async function requireAdminPermission(
  request: Request,
  permissionCode: string
) {
  const current = await requirePermission(request, permissionCode);
  const roles = await getUserRoles(current.user.id);
  if (
    !roles.some((role: { roleName: string }) => role.roleName === ROLES.ADMIN)
  ) {
    throw authError('FORBIDDEN', '仅管理员可执行此操作');
  }
  return current;
}
