/**
 * AI Hot RSS 管道行为测试（真实 PostgreSQL）。
 *
 * 验证：按 link 生成的 slug 去重写入、二次运行不重复、公开读取返回最新三条、
 * 未发布不返回、无系统 admin 时明确报错且不写入。
 *
 * Uses an isolated throwaway schema. Skips when DATABASE_URL is unset.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';

import { createTestClient, dropTestSchema } from './helpers/concurrency.mjs';

const TEST_SCHEMA = `edge_test_ai_hot_${Date.now().toString(36)}`;
let client;
let schemaCreated = false;

process.env.DATABASE_PROVIDER = 'postgres';
process.env.DB_SCHEMA = TEST_SCHEMA;
process.env.DB_SINGLETON_ENABLED = 'true';
process.env.DB_MAX_CONNECTIONS = '5';
process.env.AUTH_SECRET = 'test-secret-ai-hot';

const { db, closeDb } = await import('../../src/core/db/index.ts');
const schema = await import('../../src/config/db/schema.ts');
const { getUuid } = await import('../../src/lib/hash.ts');
const { syncAiHotPosts, getLatestAiHotPost, getLatestAiHotPosts } =
  await import('../../src/modules/ai-hot/service.ts');
const { aiHotSlug } = await import('../../src/modules/ai-hot/feed.ts');

const RUN = `ai-hot-${Date.now().toString(36)}`;
const ADMIN_ID = getUuid();
const ROLE_ID = getUuid();
const ROLE_ASSIGNMENT_ID = getUuid();

const ITEMS = [
  {
    title: '第一条',
    description: '摘要一',
    content: '<p>摘要一</p>',
    link: `https://aihot.virxact.com/items/${RUN}-a`,
    image: null,
    publishedAt: '2026-08-04T10:00:00.000Z',
  },
  {
    title: '第二条',
    description: '摘要二',
    content: '<p>摘要二</p>',
    link: `https://aihot.virxact.com/items/${RUN}-b`,
    image: null,
    publishedAt: '2026-08-04T11:00:00.000Z',
  },
  {
    title: '第三条',
    description: '摘要三',
    content: '<p>摘要三</p>',
    link: `https://aihot.virxact.com/items/${RUN}-c`,
    image: null,
    publishedAt: '2026-08-04T12:00:00.000Z',
  },
  {
    title: '第四条',
    description: '摘要四',
    content: '<p>摘要四</p>',
    link: `https://aihot.virxact.com/items/${RUN}-d`,
    image: null,
    publishedAt: '2026-08-04T13:00:00.000Z',
  },
];

const DDL = `
CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "email_verified" boolean NOT NULL DEFAULT false,
  "is_active" boolean NOT NULL DEFAULT true,
  "image" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "utm_source" text NOT NULL DEFAULT '',
  "ip" text NOT NULL DEFAULT '',
  "locale" text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS "role" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL UNIQUE,
  "title" text NOT NULL,
  "description" text,
  "status" text NOT NULL,
  "is_system" boolean NOT NULL DEFAULT false,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "sort" integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS "user_role" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "role_id" text NOT NULL REFERENCES "role"("id") ON DELETE CASCADE,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "expires_at" timestamp,
  UNIQUE ("user_id", "role_id")
);
CREATE TABLE IF NOT EXISTS "post" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "parent_id" text,
  "slug" text NOT NULL UNIQUE,
  "type" text NOT NULL,
  "title" text,
  "description" text,
  "image" text,
  "content" text,
  "categories" text,
  "tags" text,
  "author_name" text,
  "author_image" text,
  "status" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp NOT NULL,
  "deleted_at" timestamp,
  "sort" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "idx_post_type_status" ON "post"("type", "status");
`;

describe(
  'edge ai-hot sync behavior',
  {
    skip: !process.env.DATABASE_URL?.trim()
      ? 'DATABASE_URL not set - requires real PostgreSQL (pnpm test:edge)'
      : false,
  },
  () => {
    before(async () => {
      client = createTestClient();
      await client.unsafe(`CREATE SCHEMA IF NOT EXISTS "${TEST_SCHEMA}"`);
      await client.unsafe(`SET search_path TO "${TEST_SCHEMA}"`);
      await client.unsafe(DDL);
      schemaCreated = true;
      await db()
        .insert(schema.user)
        .values({
          id: ADMIN_ID,
          name: 'AI Hot Admin',
          email: `${RUN}@test.local`,
          emailVerified: true,
          isActive: true,
        });
      await db().insert(schema.role).values({
        id: ROLE_ID,
        name: 'admin',
        title: '管理员',
        status: 'active',
        isSystem: true,
      });
      await db().insert(schema.userRole).values({
        id: ROLE_ASSIGNMENT_ID,
        userId: ADMIN_ID,
        roleId: ROLE_ID,
      });
    });

    after(async () => {
      await closeDb();
      if (client && schemaCreated) await dropTestSchema(client, TEST_SCHEMA);
      if (client) await client.end();
    });

    it('首次写入全部条目，二次运行全部跳过（按 slug 去重）', async () => {
      assert.deepEqual(await syncAiHotPosts(ITEMS), {
        inserted: 4,
        skipped: 0,
      });
      assert.deepEqual(await syncAiHotPosts(ITEMS), {
        inserted: 0,
        skipped: 4,
      });
    });

    it('写入契约：slug 由 link 生成且唯一，type/status 正确', async () => {
      const rows = await db()
        .select()
        .from(schema.post)
        .where(eq(schema.post.type, 'ai-hot'));
      assert.equal(rows.length, 4);
      assert.equal(new Set(rows.map((row) => row.slug)).size, 4);
      assert.equal(new Set(rows.map((row) => row.userId)).size, 1);
      assert.equal(rows[0].userId, ADMIN_ID);
      assert.ok(rows.every((row) => row.status === 'published'));
      // categories 复用为原文链接：逐条与 feed link 比对
      const bySlug = new Map(rows.map((row) => [row.slug, row]));
      for (const item of ITEMS) {
        const row = bySlug.get(aiHotSlug(item.link));
        assert.ok(row, `slug 缺失: ${item.link}`);
        assert.equal(row.categories, item.link);
      }
    });

    it('公开读取返回最新三条，按发布日期倒序且契约完整', async () => {
      const latestPosts = await getLatestAiHotPosts();
      assert.deepEqual(
        latestPosts.map((post) => post.title),
        ['第四条', '第三条', '第二条']
      );
      assert.deepEqual(
        latestPosts.map((post) => post.url),
        [ITEMS[3].link, ITEMS[2].link, ITEMS[1].link]
      );

      const latest = await getLatestAiHotPost();
      assert.equal(latest.title, '第四条');
      assert.equal(latest.description, '摘要四');
      assert.equal(latest.url, ITEMS[3].link);
      assert.equal(latest.publishedAt, '2026-08-04T13:00:00.000Z');
      assert.ok(latest.id);
    });

    it('未发布不返回', async () => {
      await db()
        .update(schema.post)
        .set({ status: 'draft' })
        .where(eq(schema.post.slug, aiHotSlug(ITEMS[3].link)));
      assert.equal((await getLatestAiHotPost()).title, '第三条');
      await db()
        .update(schema.post)
        .set({ status: 'draft' })
        .where(eq(schema.post.slug, aiHotSlug(ITEMS[2].link)));
      assert.equal((await getLatestAiHotPost()).title, '第二条');
      await db()
        .update(schema.post)
        .set({ status: 'draft' })
        .where(eq(schema.post.slug, aiHotSlug(ITEMS[1].link)));
      await db()
        .update(schema.post)
        .set({ status: 'draft' })
        .where(eq(schema.post.slug, aiHotSlug(ITEMS[0].link)));
      assert.equal(await getLatestAiHotPost(), null);
    });

    it('无系统 admin 时明确报错，不写入', async () => {
      await db()
        .delete(schema.userRole)
        .where(eq(schema.userRole.id, ROLE_ASSIGNMENT_ID));
      await assert.rejects(
        () => syncAiHotPosts([ITEMS[0]]),
        /未找到可用的系统 admin/
      );
    });
  }
);
