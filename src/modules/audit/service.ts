import { and, count, desc, eq, gte, lt, type SQL } from 'drizzle-orm';

import { db } from '@/core/db';
import { auditLog } from '@/config/db/schema';
import { getUuid } from '@/lib/hash';

export const MAX_AUDIT_EXPORT_ROWS = 10_000;

type AuditServiceError = Error & { code: string };

function auditError(code: string, message: string): AuditServiceError {
  const error = new Error(message) as AuditServiceError;
  error.code = code;
  return error;
}

export type AuditContext = {
  ip?: string | null;
  userAgent?: string | null;
};

export type AuditFilters = {
  action?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  actorId?: string | null;
  from?: Date | null;
  to?: Date | null;
};

function optionalText(value: string | null, field: string) {
  if (value === null || value.trim() === '') return null;
  const normalized = value.trim();
  if (normalized.length > 191) {
    throw auditError('AUDIT_INVALID', `${field} 参数过长`);
  }
  return normalized;
}

function optionalDate(value: string | null, field: string) {
  if (value === null || value.trim() === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw auditError('AUDIT_INVALID', `${field} 必须是有效 ISO 8601 时间`);
  }
  return date;
}

export function parseAuditFilters(searchParams: URLSearchParams): AuditFilters {
  const from = optionalDate(searchParams.get('from'), 'from');
  const to = optionalDate(searchParams.get('to'), 'to');
  if (from && to && from >= to) {
    throw auditError('AUDIT_INVALID', 'from 必须早于 to');
  }
  return {
    action: optionalText(searchParams.get('action'), 'action'),
    resourceType: optionalText(
      searchParams.get('resourceType'),
      'resourceType'
    ),
    resourceId: optionalText(searchParams.get('resourceId'), 'resourceId'),
    actorId: optionalText(searchParams.get('actorId'), 'actorId'),
    from,
    to,
  };
}

function whereFor(filters: AuditFilters) {
  const conditions: SQL[] = [];
  if (filters.action) conditions.push(eq(auditLog.action, filters.action));
  if (filters.resourceType) {
    conditions.push(eq(auditLog.resourceType, filters.resourceType));
  }
  if (filters.resourceId) {
    conditions.push(eq(auditLog.resourceId, filters.resourceId));
  }
  if (filters.actorId) conditions.push(eq(auditLog.actorId, filters.actorId));
  if (filters.from) conditions.push(gte(auditLog.createdAt, filters.from));
  if (filters.to) conditions.push(lt(auditLog.createdAt, filters.to));
  return conditions.length ? and(...conditions) : undefined;
}

export async function listAuditLogs(input: {
  page: number;
  pageSize: number;
  filters: AuditFilters;
}) {
  return db().transaction(async (tx: any) => {
    const where = whereFor(input.filters);
    const [totalResult] = await tx
      .select({ count: count() })
      .from(auditLog)
      .where(where);
    const items = await tx
      .select()
      .from(auditLog)
      .where(where)
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items, total: Number(totalResult?.count || 0) };
  });
}

export type AuditLogInput = {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  before?: unknown;
  after?: unknown;
  auditContext?: AuditContext;
  createdAt?: Date;
};

function auditLogValues(input: AuditLogInput) {
  return {
    id: getUuid(),
    actorId: input.actorId || null,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    beforeJson:
      input.before === undefined || input.before === null
        ? null
        : JSON.stringify(input.before),
    afterJson:
      input.after === undefined || input.after === null
        ? null
        : JSON.stringify(input.after),
    ip: input.auditContext?.ip || null,
    userAgent: input.auditContext?.userAgent || null,
    ...(input.createdAt ? { createdAt: input.createdAt } : {}),
  };
}

export async function writeAuditLogInTransaction(
  tx: any,
  input: AuditLogInput
) {
  await tx.insert(auditLog).values(auditLogValues(input));
}

/**
 * 非事务审计写入（生产加固批次 B，B4）。
 * 薄封装：不改变现有事务版 `writeAuditLogInTransaction` 的语义。
 * 供认证包装层等需要"审计失败不阻断主流程"的场景使用；
 * 是否 catch 由调用方决定。
 */
export async function writeAuditLog(input: AuditLogInput) {
  await db().insert(auditLog).values(auditLogValues(input));
}

export function requestAuditContext(request: Request): AuditContext {
  const forwardedFor = request.headers.get('x-forwarded-for');
  return {
    ip:
      request.headers.get('cf-connecting-ip') ||
      forwardedFor?.split(',')[0]?.trim() ||
      null,
    userAgent: request.headers.get('user-agent'),
  };
}

function csvCell(value: unknown) {
  if (value === null || value === undefined) return '';
  const text = value instanceof Date ? value.toISOString() : String(value);
  const safeText = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

function serializeFilterDates(filters: AuditFilters) {
  return {
    ...filters,
    from: filters.from?.toISOString() || null,
    to: filters.to?.toISOString() || null,
  };
}

export async function exportAuditLogsCsv(input: {
  actorId: string;
  filters: AuditFilters;
  limit?: number;
  auditContext?: AuditContext;
}) {
  const limit = input.limit ?? MAX_AUDIT_EXPORT_ROWS;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_AUDIT_EXPORT_ROWS) {
    throw auditError(
      'EXPORT_INVALID',
      `limit 必须是 1 到 ${MAX_AUDIT_EXPORT_ROWS} 之间的整数`
    );
  }

  return db().transaction(async (tx: any) => {
    const where = whereFor(input.filters);
    const items = await tx
      .select()
      .from(auditLog)
      .where(where)
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(limit);

    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'audit.export',
      resourceType: 'audit_log',
      resourceId: 'filtered',
      after: {
        filters: serializeFilterDates(input.filters),
        limit,
        rowCount: items.length,
      },
      auditContext: input.auditContext,
    });

    const headers = [
      'id',
      'actorId',
      'action',
      'resourceType',
      'resourceId',
      'beforeJson',
      'afterJson',
      'ip',
      'userAgent',
      'createdAt',
    ];
    const rows = items.map((item: any) =>
      [
        item.id,
        item.actorId,
        item.action,
        item.resourceType,
        item.resourceId,
        item.beforeJson,
        item.afterJson,
        item.ip,
        item.userAgent,
        item.createdAt,
      ]
        .map(csvCell)
        .join(',')
    );
    return [headers.map(csvCell).join(','), ...rows, ''].join('\r\n');
  });
}
