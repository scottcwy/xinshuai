import { and, count, eq, gte, sql } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import { rateLimitEvent } from '@/config/db/schema';
import { getUuid } from '@/lib/hash';

function isPostgres() {
  return ['postgres', 'postgresql'].includes(
    envConfigs.database_provider.toLowerCase()
  );
}

/**
 * 通用 PostgreSQL 共享限流（生产加固批次 B，B1）。
 *
 * 复用 upload-requests 既有范式：同 key 先取 `pg_advisory_xact_lock(hashtext(key))`
 * 串行化判定与插入，再统计窗口内事件数，超限返回 false 且不插入新事件；
 * 未超限则插入一条 `rate_limit_event` 并返回 true。窗口为滑动窗口。
 *
 * fail-open：数据库错误、参数不合法一律返回 true，不阻断主流程；
 * 限流本身失效时业务可用性优先，安全边界由审计与告警兜底。
 */
export async function enforceDbRateLimit(input: {
  key: string;
  windowMs: number;
  limit: number;
  now?: Date;
}): Promise<boolean> {
  const key = input.key.trim();
  const windowMs = Number(input.windowMs);
  const limit = Number(input.limit);
  if (
    !key ||
    !Number.isFinite(windowMs) ||
    windowMs <= 0 ||
    !Number.isInteger(limit) ||
    limit < 1
  ) {
    return true;
  }

  try {
    const now = input.now ?? new Date();
    const since = new Date(now.getTime() - windowMs);
    return await db().transaction(async (tx: any) => {
      if (isPostgres()) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
      }
      const [recent] = await tx
        .select({ count: count() })
        .from(rateLimitEvent)
        .where(
          and(eq(rateLimitEvent.key, key), gte(rateLimitEvent.createdAt, since))
        );
      if (Number(recent?.count || 0) >= limit) return false;
      await tx.insert(rateLimitEvent).values({
        id: getUuid(),
        key,
        createdAt: now,
      });
      return true;
    });
  } catch {
    return true;
  }
}

/**
 * 清除指定 key 的全部限流事件（B3：登录成功时调用，防爆破只针对失败尝试，
 * 正常重复登录不累积计数）。fail-open：数据库错误不阻断主流程。
 */
export async function resetDbRateLimit(key: string): Promise<void> {
  const trimmed = key.trim();
  if (!trimmed) return;
  try {
    await db().delete(rateLimitEvent).where(eq(rateLimitEvent.key, trimmed));
  } catch {
    // fail-open
  }
}
