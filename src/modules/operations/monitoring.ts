/**
 * 系统状态监控的纯工具与共享类型。
 *
 * 只负责不依赖数据库/进程的格式化、时效判定与计数归并，便于单元测试；
 * 真实采集逻辑在 monitoring-service.ts。
 */

export const MEDIA_WORKER_HEARTBEAT_STALE_AFTER_MS = 90 * 1000;
export const MEDIA_TASK_24H_MS = 24 * 60 * 60 * 1000;

export const MEDIA_JOB_STATUS_KEYS = [
  'pending',
  'running',
  'succeeded',
  'failed',
] as const;

export function toIso(value: Date | string | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function isStale(
  collectedAt: Date | string | null | undefined,
  maxAgeMs: number,
  now = new Date()
) {
  if (collectedAt === null || collectedAt === undefined) return true;
  const time =
    collectedAt instanceof Date
      ? collectedAt.getTime()
      : new Date(collectedAt).getTime();
  if (!Number.isFinite(time)) return true;
  return now.getTime() - time > maxAgeMs;
}

/** 兼容不同 drizzle 驱动 `execute` 的返回结构，归一化为行数组。 */
export function rowsOf(result: unknown): Record<string, unknown>[] {
  if (!result) return [];
  if (Array.isArray(result)) {
    return result as Record<string, unknown>[];
  }
  const rows = (result as { rows?: unknown }).rows;
  if (Array.isArray(rows)) return rows as Record<string, unknown>[];
  return [];
}

/** 从一行中按候选键读取首个有限数值。 */
export function numberFromRow(
  row: Record<string, unknown> | undefined,
  keys: string[]
) {
  if (!row) return null;
  for (const key of keys) {
    const value = row[key];
    if (value === null || value === undefined) continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

export interface StatusCountRow {
  status?: string | null;
  count?: number | string | null;
}

/** 把 GROUP BY status 的行归并成固定键计数对象，缺失键补 0。 */
export function reduceStatusCounts(
  rows: StatusCountRow[],
  keys: readonly string[] = MEDIA_JOB_STATUS_KEYS
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of keys) counts[key] = 0;
  for (const row of rows) {
    const key = typeof row.status === 'string' ? row.status : '';
    if (key && counts[key] !== undefined) {
      counts[key] = Number(row.count ?? 0);
    }
  }
  return counts;
}

export function errorMessage(error: unknown, fallback = '数据源不可用') {
  if (error instanceof Error) {
    const message = error.message.trim();
    if (message) return message.slice(0, 300);
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim().slice(0, 300);
  }
  return fallback;
}

export interface MonitoringSection<Data = unknown> {
  ok: boolean;
  source: string;
  collectedAt: string;
  error?: string | null;
  stale?: boolean;
  data?: Data;
}
