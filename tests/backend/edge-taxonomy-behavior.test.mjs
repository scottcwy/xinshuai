/**
 * Taxonomy/category behavior against a real PostgreSQL.
 *
 * Covers the state machine (published/draft/archived), slug uniqueness and
 * modification conflicts, pagination/search/filter, and the published-only
 * projections the admin API and public consumers rely on.
 *
 * Skips when DATABASE_URL is unset; uses an isolated throwaway schema.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';

import { isDatabaseUniqueConflict } from '../../src/lib/database-errors.ts';
import { createTestClient, dropTestSchema } from './helpers/concurrency.mjs';

const TEST_SCHEMA = `edge_test_tax_${Date.now().toString(36)}`;
let client;
let schemaCreated = false;

process.env.DATABASE_PROVIDER = 'postgres';
process.env.DB_SCHEMA = TEST_SCHEMA;
process.env.DB_SINGLETON_ENABLED = 'true';
process.env.DB_MAX_CONNECTIONS = '10';

const { db, closeDb } = await import('../../src/core/db/index.ts');
const { TaxonomyStatus, create, getAll, list, remove, update } =
  await import('../../src/modules/taxonomy/service.ts');

const DDL = `
CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL DEFAULT 'test',
  "email" text NOT NULL DEFAULT 'test@test.com',
  "email_verified" boolean NOT NULL DEFAULT true,
  "is_active" boolean NOT NULL DEFAULT true,
  "image" text,
  "utm_source" text NOT NULL DEFAULT '',
  "ip" text NOT NULL DEFAULT '',
  "locale" text NOT NULL DEFAULT '',
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "taxonomy" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "parent_id" text,
  "slug" text NOT NULL UNIQUE,
  "type" text NOT NULL,
  "title" text NOT NULL,
  "description" text,
  "image" text,
  "icon" text,
  "status" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "deleted_at" timestamp,
  "sort" integer DEFAULT 0 NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_taxonomy_type_status" ON "taxonomy" ("type", "status");
`;

const USER_ID = 'taxonomy-user-0001';

async function seedUser() {
  const d = db();
  await d.execute(
    `INSERT INTO "user" ("id", "name", "email") VALUES ('${USER_ID}', 'Taxonomy User', 'taxonomy@example.com')
     ON CONFLICT ("id") DO NOTHING`
  );
}

async function makeCategory(overrides = {}) {
  return create({
    userId: USER_ID,
    slug: `slug-${Math.random().toString(36).slice(2, 10)}`,
    type: 'category',
    title: '测试分类',
    description: '',
    ...overrides,
  });
}

describe(
  'edge taxonomy behavior',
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
      await seedUser();
    });

    after(async () => {
      await closeDb();
      if (client && schemaCreated) await dropTestSchema(client, TEST_SCHEMA);
      if (client) await client.end();
    });

    it('create starts every category as published and lowercases the slug', async () => {
      const created = await create({
        userId: USER_ID,
        slug: 'AI-Tools',
        type: 'category',
        title: 'AI 工具',
        description: 'desc',
      });
      assert.equal(created.status, TaxonomyStatus.PUBLISHED);
      assert.equal(created.slug, 'ai-tools');
      assert.equal(created.type, 'category');
      assert.equal(created.description, 'desc');
    });

    it('list defaults to published and filters by status/type', async () => {
      const published = await makeCategory({
        slug: 'list-published',
        title: '已发布分类',
      });
      const draft = await makeCategory({
        slug: 'list-draft',
        title: '草稿分类',
      });
      await update(draft.id, { status: TaxonomyStatus.DRAFT });
      const archived = await makeCategory({
        slug: 'list-archived',
        title: '归档分类',
      });
      await update(archived.id, { status: TaxonomyStatus.ARCHIVED });

      const publishedOnly = await list({ type: 'category' });
      assert.ok(publishedOnly.items.some((item) => item.id === published.id));
      assert.ok(!publishedOnly.items.some((item) => item.id === draft.id));
      assert.ok(!publishedOnly.items.some((item) => item.id === archived.id));

      const drafts = await list({
        type: 'category',
        status: TaxonomyStatus.DRAFT,
      });
      assert.equal(drafts.items.length, 1);
      assert.equal(drafts.items[0].id, draft.id);

      const archivedList = await list({
        type: 'category',
        status: TaxonomyStatus.ARCHIVED,
      });
      assert.equal(archivedList.items.length, 1);
      assert.equal(archivedList.items[0].id, archived.id);
    });

    it('list supports search by title and slug plus pagination totals', async () => {
      const prefix = `page-${Math.random().toString(36).slice(2, 8)}`;
      const slugs = [];
      for (let i = 0; i < 15; i++) {
        const slug = `${prefix}-${String(i).padStart(2, '0')}`;
        slugs.push(slug);
        await makeCategory({ slug, title: `${prefix} 标题 ${i}` });
      }

      const byTitle = await list({
        type: 'category',
        search: `${prefix} 标题 3`,
      });
      assert.equal(byTitle.total, 1);
      assert.equal(byTitle.items[0].slug, `${prefix}-03`);

      const bySlug = await list({ type: 'category', search: `${prefix}-07` });
      assert.equal(bySlug.total, 1);

      const page2 = await list({ type: 'category', page: 2, pageSize: 5 });
      assert.equal(page2.items.length, 5);
      assert.equal(page2.total >= 15, true);
      // Distinct rows across pages, newest first.
      const ids = new Set(page2.items.map((item) => item.id));
      assert.equal(ids.size, page2.items.length);
    });

    it('getAll returns only published categories with the compact projection', async () => {
      const published = await makeCategory({
        slug: 'getall-published',
        title: '下拉分类',
      });
      const draft = await makeCategory({
        slug: 'getall-draft',
        title: '草稿下拉',
      });
      await update(draft.id, { status: TaxonomyStatus.DRAFT });

      const items = await getAll('category');
      assert.ok(items.some((item) => item.id === published.id));
      assert.ok(!items.some((item) => item.id === draft.id));
      for (const item of items) {
        assert.deepEqual(
          Object.keys(item).sort(),
          ['id', 'slug', 'title'].sort()
        );
      }
    });

    it('slug uniqueness rejects duplicates on create and on update to another row', async () => {
      const first = await makeCategory({ slug: 'unique-slug' });
      await assert.rejects(
        () => makeCategory({ slug: 'unique-slug' }),
        (err) => isDatabaseUniqueConflict(err),
        'duplicate create must hit the unique slug constraint'
      );

      const other = await makeCategory({ slug: 'unique-slug-other' });
      await assert.rejects(
        () => update(other.id, { slug: 'unique-slug' }),
        (err) => isDatabaseUniqueConflict(err),
        'updating onto an occupied slug must hit the unique constraint'
      );

      // Case-only change on the same row is fine (normalized to the same slug).
      const same = await update(first.id, { slug: 'UNIQUE-SLUG' });
      assert.equal(same.slug, 'unique-slug');
    });

    it('remove archives instead of deleting and keeps history readable', async () => {
      const target = await makeCategory({ slug: 'remove-archive' });
      await remove(target.id);

      const d = db();
      const [row] = await d
        .select()
        .from(
          await import('../../src/config/db/schema.ts').then((m) => m.taxonomy)
        )
        .where(
          eq(
            (await import('../../src/config/db/schema.ts')).taxonomy.id,
            target.id
          )
        )
        .limit(1);
      assert.ok(row, 'row must still exist after soft archive');
      assert.equal(row.status, TaxonomyStatus.ARCHIVED);
      assert.equal(row.deletedAt, null);

      const visible = await list({ type: 'category' });
      assert.ok(!visible.items.some((item) => item.id === target.id));
    });

    it('status machine: published -> draft -> archived is reflected in list/getAll', async () => {
      const target = await makeCategory({ slug: 'state-machine' });
      const draft = await update(target.id, { status: TaxonomyStatus.DRAFT });
      assert.equal(draft.status, TaxonomyStatus.DRAFT);
      const draftRow = await list({
        type: 'category',
        status: TaxonomyStatus.DRAFT,
        search: 'state-machine',
      });
      assert.equal(draftRow.total, 1);
      assert.equal(draftRow.items[0].id, target.id);

      const archived = await update(target.id, {
        status: TaxonomyStatus.ARCHIVED,
      });
      assert.equal(archived.status, TaxonomyStatus.ARCHIVED);
      const archivedRow = await list({
        type: 'category',
        status: TaxonomyStatus.ARCHIVED,
        search: 'state-machine',
      });
      assert.equal(archivedRow.total, 1);
      assert.equal(archivedRow.items[0].id, target.id);
      assert.ok(
        !(await getAll('category')).some((item) => item.id === target.id)
      );
    });
  }
);
