import { and, count, desc, eq, gte, lt, type SQL } from 'drizzle-orm';

import { db } from '@/core/db';
import { systemAlert } from '@/config/db/schema';
import {
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import { getUuid } from '@/lib/hash';

const ALERT_TYPES = new Set([
  'backup_failure',
  'worker_heartbeat',
  'media_failure',
  'capacity_threshold',
  'inquiry_notification_failure',
]);
const ALERT_SEVERITIES = new Set(['info', 'warning', 'critical']);
const ALERT_STATUSES = new Set(['open', 'resolved']);
const MAX_ALERT_TYPE_LENGTH = 100;
const MAX_ALERT_MESSAGE_LENGTH = 2_000;

type AlertServiceError = Error & { code: string };

function alertError(code: string, message: string): AlertServiceError {
  const error = new Error(message) as AlertServiceError;
  error.code = code;
  return error;
}

export function assertAlertType(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > MAX_ALERT_TYPE_LENGTH ||
    !ALERT_TYPES.has(value.trim())
  ) {
    throw alertError('ALERT_INVALID', '告警类型无效');
  }
  return value.trim();
}

export function assertAlertSeverity(value: unknown) {
  if (typeof value !== 'string' || !ALERT_SEVERITIES.has(value.trim())) {
    throw alertError('ALERT_INVALID', '告警级别无效');
  }
  return value.trim();
}

function assertAlertStatus(value: unknown) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !ALERT_STATUSES.has(value.trim())) {
    throw alertError('ALERT_INVALID', '告警状态无效');
  }
  return value.trim();
}

function assertAlertText(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > MAX_ALERT_MESSAGE_LENGTH
  ) {
    throw alertError('ALERT_INVALID', '告警消息无效');
  }
  return value.trim();
}

function parseDate(value: string | null, field: string) {
  if (value === null || value.trim() === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw alertError('ALERT_INVALID', `${field} 必须是有效 ISO 8601 时间`);
  }
  return date;
}

export function parseAlertFilters(searchParams: URLSearchParams) {
  const from = parseDate(searchParams.get('from'), 'from');
  const to = parseDate(searchParams.get('to'), 'to');
  if (from && to && from >= to) {
    throw alertError('ALERT_INVALID', 'from 必须早于 to');
  }
  const type = searchParams.get('type');
  return {
    status: assertAlertStatus(searchParams.get('status')),
    severity: searchParams.get('severity')
      ? assertAlertSeverity(searchParams.get('severity'))
      : null,
    type: type && type.trim() ? assertAlertType(type) : null,
    from,
    to,
  };
}

function whereFor(filters: ReturnType<typeof parseAlertFilters>) {
  const conditions: SQL[] = [];
  if (filters.status) conditions.push(eq(systemAlert.status, filters.status));
  if (filters.severity) {
    conditions.push(eq(systemAlert.severity, filters.severity));
  }
  if (filters.type) conditions.push(eq(systemAlert.type, filters.type));
  if (filters.from) conditions.push(gte(systemAlert.detectedAt, filters.from));
  if (filters.to) conditions.push(lt(systemAlert.detectedAt, filters.to));
  return conditions.length ? and(...conditions) : undefined;
}

export async function createSystemAlert(input: {
  type: unknown;
  severity: unknown;
  message: unknown;
  detectedAt?: Date;
}) {
  const values = {
    id: getUuid(),
    type: assertAlertType(input.type),
    severity: assertAlertSeverity(input.severity),
    status: 'open',
    message: assertAlertText(input.message),
    detectedAt: input.detectedAt || new Date(),
    resolvedBy: null,
    resolvedAt: null,
  };
  await db().insert(systemAlert).values(values);
  const [created] = await db()
    .select()
    .from(systemAlert)
    .where(eq(systemAlert.id, values.id))
    .limit(1);
  if (!created) throw alertError('INTERNAL_ERROR', '告警创建失败');
  return created;
}

export async function listSystemAlerts(input: {
  page: number;
  pageSize: number;
  filters: ReturnType<typeof parseAlertFilters>;
}) {
  return db().transaction(async (tx: any) => {
    const where = whereFor(input.filters);
    const [totalResult] = await tx
      .select({ count: count() })
      .from(systemAlert)
      .where(where);
    const items = await tx
      .select()
      .from(systemAlert)
      .where(where)
      .orderBy(desc(systemAlert.detectedAt), desc(systemAlert.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items, total: Number(totalResult?.count || 0) };
  });
}

export async function resolveSystemAlert(input: {
  alertId: string;
  resolvedBy: string;
  auditContext?: AuditContext;
  now?: Date;
}) {
  const now = input.now || new Date();
  return db().transaction(async (tx: any) => {
    const [target] = await tx
      .select()
      .from(systemAlert)
      .where(eq(systemAlert.id, input.alertId))
      .limit(1)
      .for('update');
    if (!target) throw alertError('NOT_FOUND', '告警不存在');
    if (target.status === 'resolved') return target;
    if (target.status !== 'open') {
      throw alertError('ALERT_STATE_CONFLICT', '告警状态已变化');
    }

    await tx
      .update(systemAlert)
      .set({
        status: 'resolved',
        resolvedBy: input.resolvedBy,
        resolvedAt: now,
      })
      .where(
        and(eq(systemAlert.id, input.alertId), eq(systemAlert.status, 'open'))
      );
    await writeAuditLogInTransaction(tx, {
      actorId: input.resolvedBy,
      action: 'alert.resolve',
      resourceType: 'system_alert',
      resourceId: input.alertId,
      before: {
        status: target.status,
        resolvedBy: target.resolvedBy,
        resolvedAt: target.resolvedAt,
      },
      after: {
        status: 'resolved',
        resolvedBy: input.resolvedBy,
        resolvedAt: now,
      },
      auditContext: input.auditContext,
    });
    const [updated] = await tx
      .select()
      .from(systemAlert)
      .where(eq(systemAlert.id, input.alertId))
      .limit(1);
    if (!updated) throw alertError('INTERNAL_ERROR', '告警更新失败');
    return updated;
  });
}
