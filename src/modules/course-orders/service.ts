import { and, asc, count, desc, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  auditLog,
  course,
  courseAccessGrant,
  courseOrder,
  user,
} from '@/config/db/schema';
import {
  createCourseAccessGrantInTransaction,
  revokeCourseAccessGrantInTransaction,
  type GrantAuditContext,
} from '@/modules/course-access/lifecycle-service';
import { getUuid } from '@/lib/hash';

const MAX_PAYMENT_METHOD_LENGTH = 100;
const MAX_EXTERNAL_TRADE_LENGTH = 191;
const MAX_REASON_LENGTH = 2_000;

type CourseOrderError = Error & { code: string };

function orderError(code: string, message: string): CourseOrderError {
  const error = new Error(message) as CourseOrderError;
  error.code = code;
  return error;
}

function assertAmountCents(value: unknown) {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw orderError('COURSE_ORDER_INVALID', 'amountCents 必须是非负整数');
  }
  return value as number;
}

function assertAccessDays(value: unknown) {
  if (!Number.isInteger(value) || (value as number) <= 0) {
    throw orderError('COURSE_ORDER_INVALID', 'accessDays 必须是正整数');
  }
  return value as number;
}

function assertPaymentMethod(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > MAX_PAYMENT_METHOD_LENGTH
  ) {
    throw orderError('COURSE_ORDER_INVALID', 'paymentMethod 参数无效');
  }
  return value.trim();
}

function assertExternalTradeNo(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > MAX_EXTERNAL_TRADE_LENGTH
  ) {
    throw orderError('COURSE_ORDER_INVALID', 'externalTradeNo 参数无效');
  }
  return value.trim();
}

function assertOptionalReason(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > MAX_REASON_LENGTH) {
    throw orderError('COURSE_ORDER_INVALID', 'reason 参数无效');
  }
  return value.trim() || null;
}

function normalizeDate(value: Date | string | number) {
  const date =
    value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw orderError('INTERNAL_ERROR', '订单时间数据无效');
  }
  return date;
}

function auditContext(request: Request): GrantAuditContext {
  const forwardedFor = request.headers.get('x-forwarded-for');
  return {
    ip:
      request.headers.get('cf-connecting-ip') ||
      forwardedFor?.split(',')[0]?.trim() ||
      null,
    userAgent: request.headers.get('user-agent'),
  };
}

export { auditContext };

async function getOrderCourseOrThrow(query: any, courseId: string) {
  const [targetCourse] = await query
    .select({
      id: course.id,
      accessPolicy: course.accessPolicy,
      isPublished: course.isPublished,
      deletedAt: course.deletedAt,
    })
    .from(course)
    .where(eq(course.id, courseId))
    .limit(1);
  if (!targetCourse || targetCourse.deletedAt) {
    throw orderError('NOT_FOUND', '课程不存在');
  }
  if (!targetCourse.isPublished) {
    throw orderError('COURSE_NOT_PUBLISHED', '课程尚未发布');
  }
  if (targetCourse.accessPolicy !== 'restricted') {
    throw orderError('COURSE_ORDER_INVALID', '免费课程不能创建课程订单');
  }
  return targetCourse;
}

async function getActiveUserOrThrow(query: any, userId: string) {
  const [targetUser] = await query
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, userId), eq(user.isActive, true)))
    .limit(1);
  if (!targetUser) throw orderError('NOT_FOUND', '用户不存在或已禁用');
  return targetUser;
}

async function getOrderForUpdate(query: any, orderId: string) {
  const [targetOrder] = await query
    .select()
    .from(courseOrder)
    .where(eq(courseOrder.id, orderId))
    .limit(1)
    .for('update');
  if (!targetOrder) throw orderError('NOT_FOUND', '课程订单不存在');
  return targetOrder;
}

async function writeOrderAudit(
  tx: any,
  input: {
    actorId: string;
    action: string;
    orderId: string;
    before: unknown;
    after: unknown;
    auditContext?: GrantAuditContext;
  }
) {
  await tx.insert(auditLog).values({
    id: getUuid(),
    actorId: input.actorId,
    action: input.action,
    resourceType: 'course_order',
    resourceId: input.orderId,
    beforeJson: input.before === null ? null : JSON.stringify(input.before),
    afterJson: input.after === null ? null : JSON.stringify(input.after),
    ip: input.auditContext?.ip || null,
    userAgent: input.auditContext?.userAgent || null,
  });
}

function isUniqueConflict(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  return (
    typed?.code === '23505' ||
    (typeof typed?.message === 'string' &&
      /unique|duplicate/i.test(typed.message))
  );
}

export async function createCourseOrder(input: {
  userId: string;
  courseId: string;
  amountCents: unknown;
  paymentMethod: unknown;
  externalTradeNo?: unknown;
  accessDays: unknown;
  createdBy: string;
  auditContext?: GrantAuditContext;
  now?: Date;
}) {
  const amountCents = assertAmountCents(input.amountCents);
  const paymentMethod = assertPaymentMethod(input.paymentMethod);
  const externalTradeNo = assertExternalTradeNo(input.externalTradeNo);
  const accessDays = assertAccessDays(input.accessDays);
  const now = normalizeDate(input.now || new Date());

  try {
    return await db().transaction(async (tx: any) => {
      await getOrderCourseOrThrow(tx, input.courseId);
      await getActiveUserOrThrow(tx, input.userId);

      if (externalTradeNo) {
        const [existingExternal] = await tx
          .select({ id: courseOrder.id })
          .from(courseOrder)
          .where(eq(courseOrder.externalTradeNo, externalTradeNo))
          .limit(1);
        if (existingExternal) {
          throw orderError(
            'COURSE_ORDER_EXTERNAL_TRADE_CONFLICT',
            'externalTradeNo 已被使用'
          );
        }
      }

      const orderId = getUuid();
      const orderNo = `CO-${getUuid()}`;
      await tx.insert(courseOrder).values({
        id: orderId,
        orderNo,
        userId: input.userId,
        courseId: input.courseId,
        amountCents,
        status: 'pending',
        paymentMethod,
        externalTradeNo,
        accessDays,
        createdBy: input.createdBy,
        confirmedBy: null,
        paidAt: null,
        cancelledAt: null,
        refundedBy: null,
        refundedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      await writeOrderAudit(tx, {
        actorId: input.createdBy,
        action: 'course_order.create',
        orderId,
        before: null,
        after: {
          status: 'pending',
          userId: input.userId,
          courseId: input.courseId,
        },
        auditContext: input.auditContext,
      });

      const [created] = await tx
        .select()
        .from(courseOrder)
        .where(eq(courseOrder.id, orderId))
        .limit(1);
      if (!created) throw orderError('INTERNAL_ERROR', '课程订单创建失败');
      return created;
    });
  } catch (error) {
    if (isUniqueConflict(error)) {
      throw orderError(
        'COURSE_ORDER_EXTERNAL_TRADE_CONFLICT',
        'externalTradeNo 已被使用'
      );
    }
    throw error;
  }
}

export async function listCourseOrders(input: {
  page: number;
  pageSize: number;
  status?: string | null;
  userId?: string | null;
  courseId?: string | null;
}) {
  return db().transaction(async (tx: any) => {
    const conditions = [] as any[];
    if (input.status) {
      if (
        !['pending', 'paid', 'cancelled', 'refunded'].includes(input.status)
      ) {
        throw orderError('COURSE_ORDER_INVALID', 'status 参数无效');
      }
      conditions.push(eq(courseOrder.status, input.status));
    }
    if (input.userId) conditions.push(eq(courseOrder.userId, input.userId));
    if (input.courseId)
      conditions.push(eq(courseOrder.courseId, input.courseId));
    const where = conditions.length ? and(...conditions) : undefined;
    const [totalResult] = await tx
      .select({ count: count() })
      .from(courseOrder)
      .where(where);
    const items = await tx
      .select()
      .from(courseOrder)
      .where(where)
      .orderBy(desc(courseOrder.createdAt), desc(courseOrder.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items, total: Number(totalResult?.count || 0) };
  });
}

export async function confirmCourseOrder(input: {
  orderId: string;
  confirmedBy: string;
  auditContext?: GrantAuditContext;
  now?: Date;
}) {
  const now = normalizeDate(input.now || new Date());
  return db().transaction(async (tx: any) => {
    const targetOrder = await getOrderForUpdate(tx, input.orderId);
    if (targetOrder.status === 'paid') return targetOrder;
    if (targetOrder.status !== 'pending') {
      throw orderError(
        'COURSE_ORDER_STATE_CONFLICT',
        '只有 pending 订单可以确认收款'
      );
    }
    await getOrderCourseOrThrow(tx, targetOrder.courseId);

    await tx
      .update(courseOrder)
      .set({ status: 'paid', confirmedBy: input.confirmedBy, paidAt: now })
      .where(
        and(
          eq(courseOrder.id, input.orderId),
          eq(courseOrder.status, 'pending')
        )
      );

    await createCourseAccessGrantInTransaction(tx, {
      courseId: targetOrder.courseId,
      userId: targetOrder.userId,
      days: targetOrder.accessDays,
      sourceType: 'order',
      sourceId: targetOrder.id,
      reason: `课程订单 ${targetOrder.orderNo} 确认收款`,
      grantedBy: input.confirmedBy,
      auditContext: input.auditContext,
      now,
    });

    await writeOrderAudit(tx, {
      actorId: input.confirmedBy,
      action: 'course_order.confirm',
      orderId: input.orderId,
      before: { status: 'pending' },
      after: { status: 'paid', paidAt: now },
      auditContext: input.auditContext,
    });
    const [updated] = await tx
      .select()
      .from(courseOrder)
      .where(eq(courseOrder.id, input.orderId))
      .limit(1);
    return updated;
  });
}

export async function cancelCourseOrder(input: {
  orderId: string;
  cancelledBy: string;
  auditContext?: GrantAuditContext;
  now?: Date;
}) {
  const now = normalizeDate(input.now || new Date());
  return db().transaction(async (tx: any) => {
    const targetOrder = await getOrderForUpdate(tx, input.orderId);
    if (targetOrder.status === 'cancelled') return targetOrder;
    if (targetOrder.status !== 'pending') {
      throw orderError(
        'COURSE_ORDER_STATE_CONFLICT',
        '只有 pending 订单可以取消'
      );
    }
    await tx
      .update(courseOrder)
      .set({ status: 'cancelled', cancelledAt: now })
      .where(
        and(
          eq(courseOrder.id, input.orderId),
          eq(courseOrder.status, 'pending')
        )
      );
    await writeOrderAudit(tx, {
      actorId: input.cancelledBy,
      action: 'course_order.cancel',
      orderId: input.orderId,
      before: { status: 'pending' },
      after: { status: 'cancelled', cancelledAt: now },
      auditContext: input.auditContext,
    });
    const [updated] = await tx
      .select()
      .from(courseOrder)
      .where(eq(courseOrder.id, input.orderId))
      .limit(1);
    return updated;
  });
}

export async function refundCourseOrder(input: {
  orderId: string;
  refundedBy: string;
  reason?: unknown;
  auditContext?: GrantAuditContext;
  now?: Date;
}) {
  const reason =
    assertOptionalReason(input.reason) || `课程订单 ${input.orderId} 整单退款`;
  const now = normalizeDate(input.now || new Date());
  return db().transaction(async (tx: any) => {
    const targetOrder = await getOrderForUpdate(tx, input.orderId);
    if (targetOrder.status === 'refunded') return targetOrder;
    if (targetOrder.status !== 'paid') {
      throw orderError('COURSE_ORDER_STATE_CONFLICT', '只有 paid 订单可以退款');
    }

    const [grant] = await tx
      .select({ id: courseAccessGrant.id })
      .from(courseAccessGrant)
      .where(
        and(
          eq(courseAccessGrant.sourceType, 'order'),
          eq(courseAccessGrant.sourceId, targetOrder.id)
        )
      )
      .limit(1);
    if (!grant) {
      throw orderError(
        'COURSE_ORDER_STATE_CONFLICT',
        '订单缺少对应课程访问资格，无法退款'
      );
    }
    await revokeCourseAccessGrantInTransaction(tx, {
      grantId: grant.id,
      revokedBy: input.refundedBy,
      reason,
      auditContext: input.auditContext,
      now,
      expectedSourceType: 'order',
      expectedSourceId: targetOrder.id,
    });

    await tx
      .update(courseOrder)
      .set({
        status: 'refunded',
        refundedBy: input.refundedBy,
        refundedAt: now,
      })
      .where(
        and(eq(courseOrder.id, input.orderId), eq(courseOrder.status, 'paid'))
      );
    await writeOrderAudit(tx, {
      actorId: input.refundedBy,
      action: 'course_order.refund',
      orderId: input.orderId,
      before: { status: 'paid' },
      after: { status: 'refunded', refundedAt: now, reason },
      auditContext: input.auditContext,
    });
    const [updated] = await tx
      .select()
      .from(courseOrder)
      .where(eq(courseOrder.id, input.orderId))
      .limit(1);
    return updated;
  });
}
