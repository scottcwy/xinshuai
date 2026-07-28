import { and, asc, eq, gt, inArray, isNull, or } from 'drizzle-orm';

import { matchPermission, ROLES } from '@/core/auth/rbac';
import { db } from '@/core/db';
import {
  course,
  courseTeacher,
  role,
  user,
  userRole,
} from '@/config/db/schema';
import { getUserPermissionCodes, getUserRoles } from '@/modules/rbac/service';
import { getUuid } from '@/lib/hash';

import {
  advanceCourseDraft,
  type CourseLifecycleAuditContext,
} from './lifecycle-service';
import { canAccessManagedCourse } from './policy';

type CourseAccessError = Error & { code: string };

function courseError(code: string, message: string): CourseAccessError {
  const error = new Error(message) as CourseAccessError;
  error.code = code;
  return error;
}

function activeRoleCondition(now = new Date()) {
  return or(isNull(userRole.expiresAt), gt(userRole.expiresAt, now));
}

export async function hasManagedCoursePermission(
  userId: string,
  courseId: string,
  permissionCode: string
) {
  const [targetCourse] = await db()
    .select({ id: course.id })
    .from(course)
    .where(and(eq(course.id, courseId), isNull(course.deletedAt)))
    .limit(1);
  if (!targetCourse) return false;

  const permissionCodes = await getUserPermissionCodes(userId);
  const roles = await getUserRoles(userId);
  const isAdmin = roles.some(
    (item: { roleName: string }) => item.roleName === ROLES.ADMIN
  );
  const isTeacher = roles.some(
    (item: { roleName: string }) => item.roleName === ROLES.TEACHER
  );

  let isBound = false;
  if (isTeacher && !isAdmin) {
    const [binding] = await db()
      .select({ id: courseTeacher.id })
      .from(courseTeacher)
      .where(
        and(
          eq(courseTeacher.courseId, courseId),
          eq(courseTeacher.teacherUserId, userId)
        )
      )
      .limit(1);
    isBound = Boolean(binding);
  }

  return canAccessManagedCourse({
    hasPermission: matchPermission(permissionCode, permissionCodes),
    isAdmin,
    isTeacher,
    isBound,
  });
}

export async function replaceCourseTeachers(input: {
  courseId: string;
  teacherUserIds: string[];
  expectedDraftVersion: unknown;
  assignedBy: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  const ids = [...new Set(input.teacherUserIds.filter(Boolean))];

  return db().transaction(async (tx: any) => {
    const [targetCourse] = await tx
      .select({ id: course.id })
      .from(course)
      .where(and(eq(course.id, input.courseId), isNull(course.deletedAt)))
      .limit(1);
    if (!targetCourse) throw courseError('NOT_FOUND', '课程不存在');

    const existing = await tx
      .select({ teacherUserId: courseTeacher.teacherUserId })
      .from(courseTeacher)
      .where(eq(courseTeacher.courseId, input.courseId))
      .orderBy(asc(courseTeacher.teacherUserId));

    const validTeachers = ids.length
      ? await tx
          .select({ id: user.id })
          .from(user)
          .innerJoin(userRole, eq(userRole.userId, user.id))
          .innerJoin(role, eq(userRole.roleId, role.id))
          .where(
            and(
              inArray(user.id, ids),
              eq(user.isActive, true),
              eq(role.name, ROLES.TEACHER),
              eq(role.status, 'active'),
              activeRoleCondition()
            )
          )
      : [];
    if (validTeachers.length !== ids.length) {
      throw courseError(
        'INVALID_TEACHER',
        '绑定对象必须是当前有效的 teacher 用户'
      );
    }

    await advanceCourseDraft(tx, {
      courseId: input.courseId,
      expectedDraftVersion: input.expectedDraftVersion,
      actorId: input.assignedBy,
      action: 'course.teachers.replace',
      before: existing.map((item: any) => item.teacherUserId),
      after: ids,
      auditContext: input.auditContext,
    });
    await tx
      .delete(courseTeacher)
      .where(eq(courseTeacher.courseId, input.courseId));
    if (ids.length > 0) {
      await tx.insert(courseTeacher).values(
        ids.map((teacherUserId) => ({
          id: getUuid(),
          courseId: input.courseId,
          teacherUserId,
          assignedBy: input.assignedBy,
        }))
      );
    }

    return ids;
  });
}

export async function getCourseTeachers(courseId: string) {
  const [targetCourse] = await db()
    .select({ id: course.id })
    .from(course)
    .where(and(eq(course.id, courseId), isNull(course.deletedAt)))
    .limit(1);
  if (!targetCourse) throw courseError('NOT_FOUND', '课程不存在');

  return db()
    .select({
      id: courseTeacher.id,
      teacherUserId: courseTeacher.teacherUserId,
      teacherName: user.name,
      teacherEmail: user.email,
      assignedBy: courseTeacher.assignedBy,
      createdAt: courseTeacher.createdAt,
    })
    .from(courseTeacher)
    .innerJoin(user, eq(courseTeacher.teacherUserId, user.id))
    .where(eq(courseTeacher.courseId, courseId))
    .orderBy(asc(user.name), asc(user.id));
}
