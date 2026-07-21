import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  isNull,
  like,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { db } from '@/core/db';
import { createEmailProvider } from '@/core/email/provider';
import { envConfigs } from '@/config';
import {
  inquiry,
  inquiryAttempt,
  siteContentDocument,
  siteContentVersion,
} from '@/config/db/schema';
import { createSystemAlert } from '@/modules/alerts/service';
import {
  requestAuditContext,
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import { getAllConfigs } from '@/modules/config/service';
import { parseStoredSiteContentForKey } from '@/modules/site-content/policy';
import { getUuid, sha256Hex } from '@/lib/hash';
import { lockInquiryQuotaInvariant } from '@/lib/postgres-invariants';

import {
  messagePreview,
  normalizeInquiryDedupeInput,
  normalizeInquiryEmail,
  parseInquiryBoolean,
  parseInquiryDate,
  parseInquiryInput,
  type InquiryInput,
} from './policy';
import {
  assertTurnstileAccepted,
  TurnstileUnavailableError,
  verifyTurnstile,
} from './turnstile';

const INQUIRY_RATE_WINDOW_MS = 10 * 60 * 1000;
const INQUIRY_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
const INQUIRY_GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const INQUIRY_IP_WINDOW_LIMIT = 5;
const INQUIRY_IP_DAILY_LIMIT = 20;
const INQUIRY_GLOBAL_LIMIT = 100;
const INQUIRY_DEDUPE_WINDOW_MS = 10 * 60 * 1000;
const INQUIRY_SOFT_DELETE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const INQUIRY_MAX_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

type InquiryError = Error & { code: string };

function inquiryError(code: string, message: string): InquiryError {
  const error = new Error(message) as InquiryError;
  error.code = code;
  return error;
}

function getRequestIp(request: Request) {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

async function getPublishedSiteConfig(tx: any) {
  const [document] = await tx
    .select()
    .from(siteContentDocument)
    .where(eq(siteContentDocument.key, 'site-config'))
    .limit(1);
  if (!document || document.publishedVersion === null) {
    throw inquiryError('INQUIRY_INVALID', '留言服务尚未配置');
  }
  const [version] = await tx
    .select()
    .from(siteContentVersion)
    .where(
      and(
        eq(siteContentVersion.documentId, document.id),
        eq(siteContentVersion.version, document.publishedVersion)
      )
    )
    .limit(1);
  if (!version) throw inquiryError('INQUIRY_INVALID', '留言服务尚未配置');
  return parseStoredSiteContentForKey('site-config', version.contentJson) as {
    contactEmail: string;
    inquiryServices: Array<{ id: string }>;
  };
}

async function reserveAttempt(ipHash: string, now: Date) {
  return db().transaction(async (tx: any) => {
    await lockInquiryQuotaInvariant(tx);
    const ipSince = new Date(now.getTime() - INQUIRY_RATE_WINDOW_MS);
    const dailySince = new Date(now.getTime() - INQUIRY_DAILY_WINDOW_MS);
    const globalSince = new Date(now.getTime() - INQUIRY_GLOBAL_WINDOW_MS);

    const [ipResult] = await tx
      .select({ count: count() })
      .from(inquiryAttempt)
      .where(
        and(
          eq(inquiryAttempt.ipHash, ipHash),
          gte(inquiryAttempt.createdAt, ipSince)
        )
      );
    const [dailyResult] = await tx
      .select({ count: count() })
      .from(inquiryAttempt)
      .where(
        and(
          eq(inquiryAttempt.ipHash, ipHash),
          gte(inquiryAttempt.createdAt, dailySince)
        )
      );
    const [globalResult] = await tx
      .select({ count: count() })
      .from(inquiryAttempt)
      .where(gte(inquiryAttempt.createdAt, globalSince));

    const limited =
      Number(ipResult?.count || 0) >= INQUIRY_IP_WINDOW_LIMIT ||
      Number(dailyResult?.count || 0) >= INQUIRY_IP_DAILY_LIMIT ||
      Number(globalResult?.count || 0) >= INQUIRY_GLOBAL_LIMIT;
    if (limited) return { limited: true };

    await tx.insert(inquiryAttempt).values({
      id: getUuid(),
      ipHash,
      createdAt: now,
    });

    return { limited: false };
  });
}

function publicInquiry(row: any, detail = false) {
  const common = {
    id: row.id,
    email: row.email,
    name: row.name,
    company: row.company,
    service: row.service,
    budget: row.budget,
    isRead: row.isRead,
    readAt: row.readAt,
    notificationStatus: row.notificationStatus,
    createdAt: row.createdAt,
    deletedAt: row.deletedAt,
    purgeAfter: row.purgeAfter,
  };
  if (!detail) {
    return { ...common, messagePreview: messagePreview(row.message) };
  }
  return {
    ...common,
    message: row.message,
    notificationErrorCode: row.notificationErrorCode,
    updatedAt: row.updatedAt,
  };
}

async function sendInquiryNotification(input: {
  recipient: string;
  inquiry: InquiryInput;
}) {
  const configs = await getAllConfigs();
  const context = createEmailProvider(configs);
  if (!context)
    return { success: false, errorCode: 'EMAIL_DELIVERY_UNAVAILABLE' };
  const result = await context.provider.sendEmail({
    from: context.from,
    to: input.recipient,
    replyTo: input.inquiry.email,
    subject: `新的商务留言：${input.inquiry.service}`,
    text: [
      `联系人：${input.inquiry.name}`,
      `邮箱：${input.inquiry.email}`,
      `公司：${input.inquiry.company || '-'}`,
      `服务：${input.inquiry.service}`,
      `预算：${input.inquiry.budget || '-'}`,
      '',
      input.inquiry.message || '-',
    ].join('\n'),
  });
  return {
    success: result.success,
    errorCode: result.success ? null : 'EMAIL_DELIVERY_UNAVAILABLE',
  };
}

async function markNotificationResult(input: {
  inquiryId: string;
  result: { success: boolean; errorCode: string | null };
}) {
  if (input.result.success) {
    await db()
      .update(inquiry)
      .set({ notificationStatus: 'sent', notificationErrorCode: null })
      .where(eq(inquiry.id, input.inquiryId));
    return;
  }

  await db()
    .update(inquiry)
    .set({
      notificationStatus: 'failed',
      notificationErrorCode: input.result.errorCode,
    })
    .where(eq(inquiry.id, input.inquiryId));
  try {
    await createSystemAlert({
      type: 'inquiry_notification_failure',
      severity: 'warning',
      message: '商务留言通知邮件发送失败，已保留留言记录',
    });
  } catch {
    // The inquiry remains durable even if alert delivery is unavailable.
  }
}

export async function createInquiry(input: {
  value: unknown;
  request: Request;
}) {
  const ip = getRequestIp(input.request);
  const ipHash = await sha256Hex(ip);
  const value = parseInquiryInput(input.value);
  let challenge;
  try {
    challenge = await verifyTurnstile(value.turnstileToken, ip);
  } catch (error) {
    if (error instanceof TurnstileUnavailableError) {
      throw inquiryError(
        'INQUIRY_CHALLENGE_UNAVAILABLE',
        '安全验证服务暂不可用'
      );
    }
    throw error;
  }
  assertTurnstileAccepted(challenge);

  const attempt = await reserveAttempt(ipHash, new Date());
  if (attempt.limited) {
    throw inquiryError('INQUIRY_RATE_LIMITED', '留言提交过于频繁，请稍后重试');
  }

  const dedupeKey = await sha256Hex(normalizeInquiryDedupeInput(value));
  const now = new Date();
  const persisted = await db().transaction(async (tx: any) => {
    const config = await getPublishedSiteConfig(tx);
    if (!config.inquiryServices.some((item) => item.id === value.service)) {
      throw inquiryError('INQUIRY_INVALID', '服务类型无效');
    }

    const [duplicate] = await tx
      .select({ id: inquiry.id })
      .from(inquiry)
      .where(
        and(
          eq(inquiry.dedupeKey, dedupeKey),
          gte(
            inquiry.createdAt,
            new Date(now.getTime() - INQUIRY_DEDUPE_WINDOW_MS)
          )
        )
      )
      .orderBy(desc(inquiry.createdAt), desc(inquiry.id))
      .limit(1);
    if (duplicate) return { duplicate: true as const, inquiryId: duplicate.id };

    const id = getUuid();
    await tx.insert(inquiry).values({
      id,
      email: normalizeInquiryEmail(value.email),
      name: value.name,
      company: value.company,
      service: value.service,
      budget: value.budget,
      message: value.message,
      dedupeKey,
      ipHash,
      isRead: false,
      readAt: null,
      notificationStatus: 'pending',
      notificationErrorCode: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      purgeAfter: null,
    });
    return {
      duplicate: false as const,
      inquiryId: id,
      notificationRecipient: config.contactEmail,
    };
  });

  if (persisted.duplicate) return { status: 'received' as const };

  let notificationResult: { success: boolean; errorCode: string | null };
  try {
    notificationResult = await sendInquiryNotification({
      recipient: persisted.notificationRecipient,
      inquiry: value,
    });
  } catch {
    notificationResult = {
      success: false,
      errorCode: 'EMAIL_DELIVERY_UNAVAILABLE',
    };
  }
  await markNotificationResult({
    inquiryId: persisted.inquiryId,
    result: notificationResult,
  });
  return { status: 'received' as const };
}

export function parseInquiryFilters(searchParams: URLSearchParams) {
  const search = searchParams.get('search')?.trim() || null;
  if (search && search.length > 100) {
    throw inquiryError('INQUIRY_INVALID', 'search 不能超过 100 个字符');
  }
  const from = parseInquiryDate(searchParams.get('from'), 'from');
  const to = parseInquiryDate(searchParams.get('to'), 'to');
  if (from && to && from >= to) {
    throw inquiryError('INQUIRY_INVALID', 'from 必须早于 to');
  }
  return {
    search,
    service: searchParams.get('service')?.trim() || null,
    isRead: parseInquiryBoolean(searchParams.get('isRead'), 'isRead'),
    deleted: parseInquiryBoolean(searchParams.get('deleted'), 'deleted'),
    from,
    to,
  };
}

function inquiryWhere(filters: ReturnType<typeof parseInquiryFilters>) {
  const conditions: SQL[] = [];
  if (filters.search) {
    conditions.push(
      or(
        like(inquiry.name, `%${filters.search}%`),
        like(inquiry.email, `%${filters.search}%`),
        like(inquiry.company, `%${filters.search}%`)
      )!
    );
  }
  if (filters.service) conditions.push(eq(inquiry.service, filters.service));
  if (filters.isRead !== undefined)
    conditions.push(eq(inquiry.isRead, filters.isRead));
  if (filters.deleted === true)
    conditions.push(sql`${inquiry.deletedAt} is not null`);
  if (filters.deleted !== true) conditions.push(isNull(inquiry.deletedAt));
  if (filters.from) conditions.push(gte(inquiry.createdAt, filters.from));
  if (filters.to) conditions.push(lt(inquiry.createdAt, filters.to));
  return conditions.length ? and(...conditions) : undefined;
}

export async function listAdminInquiries(input: {
  page: number;
  pageSize: number;
  filters: ReturnType<typeof parseInquiryFilters>;
}) {
  return db().transaction(async (tx: any) => {
    const where = inquiryWhere(input.filters);
    const [total] = await tx
      .select({ count: count() })
      .from(inquiry)
      .where(where);
    const rows = await tx
      .select()
      .from(inquiry)
      .where(where)
      .orderBy(desc(inquiry.createdAt), desc(inquiry.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return {
      items: rows.map((row: any) => publicInquiry(row)),
      total: Number(total?.count || 0),
    };
  });
}

export async function getAdminInquiry(inquiryId: string) {
  const [row] = await db()
    .select()
    .from(inquiry)
    .where(eq(inquiry.id, inquiryId))
    .limit(1);
  if (!row) throw inquiryError('NOT_FOUND', '留言不存在');
  return publicInquiry(row, true);
}

export async function updateInquiryRead(input: {
  inquiryId: string;
  isRead: boolean;
  actorId: string;
  auditContext?: AuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const [before] = await tx
      .select()
      .from(inquiry)
      .where(eq(inquiry.id, input.inquiryId))
      .limit(1)
      .for('update');
    if (!before) throw inquiryError('NOT_FOUND', '留言不存在');
    if (before.isRead === input.isRead) return publicInquiry(before, true);
    const readAt = input.isRead ? new Date() : null;
    await tx
      .update(inquiry)
      .set({ isRead: input.isRead, readAt })
      .where(eq(inquiry.id, input.inquiryId));
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'inquiry.read_state_changed',
      resourceType: 'inquiry',
      resourceId: input.inquiryId,
      before: { isRead: before.isRead },
      after: { isRead: input.isRead },
      auditContext: input.auditContext,
    });
    const [updated] = await tx
      .select()
      .from(inquiry)
      .where(eq(inquiry.id, input.inquiryId))
      .limit(1);
    return publicInquiry(updated, true);
  });
}

export async function deleteInquiry(input: {
  inquiryId: string;
  actorId: string;
  auditContext?: AuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const [before] = await tx
      .select()
      .from(inquiry)
      .where(eq(inquiry.id, input.inquiryId))
      .limit(1)
      .for('update');
    if (!before) throw inquiryError('NOT_FOUND', '留言不存在');
    if (before.deletedAt) return publicInquiry(before, true);
    const deletedAt = new Date();
    const purgeAfter = new Date(
      deletedAt.getTime() + INQUIRY_SOFT_DELETE_WINDOW_MS
    );
    await tx
      .update(inquiry)
      .set({ deletedAt, purgeAfter })
      .where(eq(inquiry.id, input.inquiryId));
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'inquiry.deleted',
      resourceType: 'inquiry',
      resourceId: input.inquiryId,
      before: { deletedAt: null },
      after: { deletedAt: 'set' },
      auditContext: input.auditContext,
    });
    const [updated] = await tx
      .select()
      .from(inquiry)
      .where(eq(inquiry.id, input.inquiryId))
      .limit(1);
    return publicInquiry(updated, true);
  });
}

export async function restoreInquiry(input: {
  inquiryId: string;
  actorId: string;
  auditContext?: AuditContext;
  now?: Date;
}) {
  const now = input.now || new Date();
  return db().transaction(async (tx: any) => {
    const [before] = await tx
      .select()
      .from(inquiry)
      .where(eq(inquiry.id, input.inquiryId))
      .limit(1)
      .for('update');
    if (!before) throw inquiryError('NOT_FOUND', '留言不存在');
    if (!before.deletedAt) return publicInquiry(before, true);
    if (
      now.getTime() - before.deletedAt.getTime() >=
      INQUIRY_SOFT_DELETE_WINDOW_MS
    ) {
      throw inquiryError('INQUIRY_INVALID', '留言恢复窗口已过期');
    }
    await tx
      .update(inquiry)
      .set({ deletedAt: null, purgeAfter: null })
      .where(eq(inquiry.id, input.inquiryId));
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'inquiry.restored',
      resourceType: 'inquiry',
      resourceId: input.inquiryId,
      before: { deletedAt: 'set' },
      after: { deletedAt: null },
      auditContext: input.auditContext,
    });
    const [updated] = await tx
      .select()
      .from(inquiry)
      .where(eq(inquiry.id, input.inquiryId))
      .limit(1);
    return publicInquiry(updated, true);
  });
}

export async function purgeExpiredInquiries(now = new Date()) {
  const maxAge = new Date(now.getTime() - INQUIRY_MAX_RETENTION_MS);
  const deleted = await db()
    .delete(inquiry)
    .where(
      or(
        lt(inquiry.createdAt, maxAge),
        and(sql`${inquiry.deletedAt} is not null`, lt(inquiry.purgeAfter, now))
      )
    )
    .returning({ id: inquiry.id });
  return deleted.length;
}
