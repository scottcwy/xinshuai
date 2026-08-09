/**
 * 生产加固批次 B（B1）：通用 DB 限流 helper 契约测试。
 * 需要专用 PostgreSQL 测试运行时（pnpm test:backend）。
 * 覆盖：窗口第 N+1 次拒绝、窗口滑动放行、不同 key 隔离、
 * 并发同 key 在 advisory lock 下不超发、DB 错误 fail-open。
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import {
  assertDedicatedDatabaseTestRuntime,
  createTestClient,
  dropTestSchema,
  runConcurrent,
} from './helpers/concurrency.mjs';

const TEST_SCHEMA = `edge_test_rate_limit_${Date.now().toString(36)}`;
let client;
let schemaCreated = false;

process.env.DATABASE_PROVIDER = 'postgres';
process.env.DB_SCHEMA = TEST_SCHEMA;
process.env.DB_SINGLETON_ENABLED = 'true';
process.env.DB_MAX_CONNECTIONS = '10';
process.env.AUTH_SECRET = 'test-secret-rate-limit';
process.env.VITE_APP_URL = 'http://localhost:3000';
assertDedicatedDatabaseTestRuntime();

const { db, closeDb } = await import('../../src/core/db/index.ts');
const { enforceDbRateLimit } = await import('../../src/lib/rate-limit-db.ts');

// 与 drizzle/0018_*.sql 保持同构（id uuid pk、key text not null、
// created_at timestamptz default now()、索引 (key, created_at)）。
const DDL = `
CREATE TABLE IF NOT EXISTS "rate_limit_event" (
  "id" uuid PRIMARY KEY NOT NULL,
  "key" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_rate_limit_event_key_created"
  ON "rate_limit_event" ("key", "created_at");
`;

const WINDOW_MS = 60 * 1000;
const BASE = new Date('2026-01-01T00:00:00.000Z');

describe('rate-limit-db contract', () => {
  before(async () => {
    client = createTestClient();
    await client.unsafe(`CREATE SCHEMA IF NOT EXISTS "${TEST_SCHEMA}"`);
    await client.unsafe(`SET search_path TO "${TEST_SCHEMA}"`);
    await client.unsafe(DDL);
    schemaCreated = true;
  });

  after(async () => {
    await closeDb();
    if (client && schemaCreated) await dropTestSchema(client, TEST_SCHEMA);
    if (client) await client.end();
  });

  it('窗口内第 N+1 次拒绝', async () => {
    const key = `test:window:${Date.now()}`;
    for (let i = 0; i < 3; i += 1) {
      assert.equal(
        await enforceDbRateLimit({
          key,
          windowMs: WINDOW_MS,
          limit: 3,
          now: BASE,
        }),
        true,
        `第 ${i + 1} 次应放行`
      );
    }
    assert.equal(
      await enforceDbRateLimit({
        key,
        windowMs: WINDOW_MS,
        limit: 3,
        now: BASE,
      }),
      false,
      '第 4 次应被拒绝'
    );
  });

  it('窗口滑动后放行', async () => {
    const key = `test:slide:${Date.now()}`;
    assert.equal(
      await enforceDbRateLimit({ key, windowMs: 1000, limit: 2, now: BASE }),
      true
    );
    assert.equal(
      await enforceDbRateLimit({ key, windowMs: 1000, limit: 2, now: BASE }),
      true
    );
    assert.equal(
      await enforceDbRateLimit({ key, windowMs: 1000, limit: 2, now: BASE }),
      false
    );
    // 超过窗口后旧事件不再计数（滑动窗口放行）。
    assert.equal(
      await enforceDbRateLimit({
        key,
        windowMs: 1000,
        limit: 2,
        now: new Date(BASE.getTime() + 1001),
      }),
      true
    );
  });

  it('不同 key 互不影响', async () => {
    const keyA = `test:isolate:a:${Date.now()}`;
    const keyB = `test:isolate:b:${Date.now()}`;
    await enforceDbRateLimit({
      key: keyA,
      windowMs: WINDOW_MS,
      limit: 1,
      now: BASE,
    });
    assert.equal(
      await enforceDbRateLimit({
        key: keyA,
        windowMs: WINDOW_MS,
        limit: 1,
        now: BASE,
      }),
      false,
      'keyA 已超限'
    );
    assert.equal(
      await enforceDbRateLimit({
        key: keyB,
        windowMs: WINDOW_MS,
        limit: 1,
        now: BASE,
      }),
      true,
      'keyB 独立计数'
    );
  });

  it('并发同 key 在 advisory lock 下放行数不超过 limit', async () => {
    const key = `test:concurrent:${Date.now()}`;
    const limit = 5;
    const results = await runConcurrent(10, () =>
      enforceDbRateLimit({ key, windowMs: WINDOW_MS, limit })
    );
    const allowed = results.filter(
      (r) => r.status === 'fulfilled' && r.value === true
    ).length;
    assert.equal(allowed, limit, `应恰好放行 ${limit} 次，实际 ${allowed} 次`);
    // 兜底：事件行数也不得超过 limit。
    const { sql } = await import('drizzle-orm');
    const [row] = await db().execute(
      sql`SELECT count(*)::int AS c FROM "rate_limit_event" WHERE "key" = ${key}`
    );
    const total = Number(row?.c ?? 0);
    assert.equal(total, limit, `事件行数应等于 ${limit}，实际 ${total}`);
  });

  it('resetDbRateLimit 清除计数后重新放行', async () => {
    const key = `test:reset:${Date.now()}`;
    const { resetDbRateLimit } = await import('../../src/lib/rate-limit-db.ts');
    assert.equal(
      await enforceDbRateLimit({
        key,
        windowMs: WINDOW_MS,
        limit: 1,
        now: BASE,
      }),
      true
    );
    assert.equal(
      await enforceDbRateLimit({
        key,
        windowMs: WINDOW_MS,
        limit: 1,
        now: BASE,
      }),
      false,
      '重置前应超限'
    );
    await resetDbRateLimit(key);
    assert.equal(
      await enforceDbRateLimit({
        key,
        windowMs: WINDOW_MS,
        limit: 1,
        now: BASE,
      }),
      true,
      '重置后应重新放行'
    );
  });

  it('DB 错误 fail-open（返回 true 不阻断主流程）', async () => {
    await client.unsafe(`DROP TABLE IF EXISTS "rate_limit_event"`);
    assert.equal(
      await enforceDbRateLimit({
        key: 'test:failopen',
        windowMs: WINDOW_MS,
        limit: 1,
      }),
      true,
      '表不存在时仍应放行'
    );
  });
});
