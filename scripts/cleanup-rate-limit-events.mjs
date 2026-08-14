#!/usr/bin/env node
/**
 * rate_limit_event 清理脚本（media-access-batch-and-rate-limit-v1 §2.1-5）。
 *
 * 依赖迁移 0020 的 idx_rate_limit_event_created 索引；按 ctid 分批删除
 * created_at < now() - interval '7 days' 的旧事件（每批 ≤10000），避免长事务/长锁。
 * 7 天窗口与 1 小时滑动限流窗口无交集，不会误删窗口内计数。
 *
 * 独立脚本 + 外部 scheduler 每日执行；清理失败 fail-open（只记录事件，不阻断业务）。
 * 使用方式：DATABASE_URL=... node scripts/cleanup-rate-limit-events.mjs
 */
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);

export const CLEANUP_RETENTION_DAYS = 7;
export const DEFAULT_BATCH_SIZE = 10_000;
const MAX_BATCHES = 10_000;

function requiredEnv(env, name, ...aliases) {
  for (const candidate of [name, ...aliases]) {
    const value = env[candidate]?.trim();
    if (value) return value;
  }
  throw new Error(`${name} is required`);
}

function logEvent(event, fields = {}) {
  console.log(JSON.stringify({ event, ...fields }));
}

function redactErrorMessage(error, secrets) {
  let message = error instanceof Error ? error.message : 'cleanup failed';
  for (const secret of secrets) {
    if (secret) message = message.replaceAll(secret, '[REDACTED]');
  }
  return message.replaceAll(
    /postgres(?:ql)?:\/\/[^\s'"`]+/gi,
    'postgres://[REDACTED]'
  );
}

function normalizeBatchSize(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > DEFAULT_BATCH_SIZE) {
    throw new Error(
      `batchSize must be an integer in [1, ${DEFAULT_BATCH_SIZE}], got ${value}`
    );
  }
  return parsed;
}

/**
 * 分批删除超过保留窗口的 rate_limit_event，返回删除总数与批次数。
 * 任意一批失败即抛错（由调用方按 fail-open 处理）。
 */
export async function cleanupRateLimitEvents(env = process.env, options = {}) {
  const databaseUrl = requiredEnv(env, 'DATABASE_URL');
  const batchSize = normalizeBatchSize(
    options.batchSize ??
      env.RATE_LIMIT_EVENT_CLEANUP_BATCH_SIZE ??
      DEFAULT_BATCH_SIZE
  );
  const psql = [
    `--dbname=${databaseUrl}`,
    '--no-psqlrc',
    '--set',
    'ON_ERROR_STOP=1',
    '--tuples-only',
    '--no-align',
  ];
  let deleted = 0;
  let batches = 0;
  for (;;) {
    const result = await execFile('psql', [
      ...psql,
      '--command',
      `WITH deleted AS (
         DELETE FROM rate_limit_event
         WHERE ctid IN (
           SELECT ctid FROM rate_limit_event
           WHERE created_at < now() - interval '${CLEANUP_RETENTION_DAYS} days'
           LIMIT ${batchSize}
         )
         RETURNING id
       ) SELECT count(*) FROM deleted;`,
    ]);
    batches += 1;
    const count = Number((result.stdout || '').trim());
    if (!Number.isInteger(count) || count < 0) {
      throw new Error(`unexpected psql output: ${result.stdout || '(empty)'}`);
    }
    deleted += count;
    if (count < batchSize) break;
    if (batches >= MAX_BATCHES) {
      throw new Error(`cleanup exceeded ${MAX_BATCHES} batches`);
    }
  }
  logEvent('rate_limit_event_cleanup_succeeded', { deleted, batches });
  return { deleted, batches };
}

if (process.argv[1]?.endsWith('/cleanup-rate-limit-events.mjs')) {
  try {
    await cleanupRateLimitEvents();
  } catch (error) {
    // fail-open：清理失败不阻断业务（spec §2.1-5），记录事件供外部 scheduler 观察。
    logEvent('rate_limit_event_cleanup_failed', {
      message: redactErrorMessage(error, [process.env.DATABASE_URL]),
    });
  }
}
