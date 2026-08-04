/**
 * Phase 1: Site-content publish & rollback race condition tests.
 * Requires real PostgreSQL (DATABASE_URL env).
 * Uses barrier-based concurrency - no random sleeps.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { sql } from 'drizzle-orm';

import {
  Barrier,
  createTestClient,
  dropTestSchema,
  errorCode,
  runConcurrent,
  summarize,
} from './helpers/concurrency.mjs';

// Environment setup - must set BEFORE importing app modules
const TEST_SCHEMA = `edge_test_sc_${Date.now().toString(36)}`;
let client;
let schemaCreated = false;

process.env.DATABASE_PROVIDER = 'postgres';
process.env.DB_SCHEMA = TEST_SCHEMA;
process.env.DB_SINGLETON_ENABLED = 'true';
process.env.DB_MAX_CONNECTIONS = '10';
process.env.AUTH_SECRET = 'test-secret-for-concurrency';
process.env.VITE_APP_URL = 'http://localhost:3000';

const { db, closeDb } = await import('../../src/core/db/index.ts');
const {
  getSiteContent,
  updateSiteContentDraft,
  publishSiteContent,
  rollbackSiteContent,
  getPublicSiteContent,
  listSiteContentVersions,
} = await import('../../src/modules/site-content/service.ts');

const DDL = `
CREATE TABLE IF NOT EXISTS "site_content_document" (
  "id" text PRIMARY KEY,
  "key" text NOT NULL UNIQUE,
  "draft_json" text NOT NULL DEFAULT '{}',
  "schema_version" integer NOT NULL DEFAULT 1,
  "version" integer NOT NULL DEFAULT 0,
  "published_version" integer,
  "updated_by" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "published_at" timestamp
);
CREATE TABLE IF NOT EXISTS "site_content_version" (
  "id" text PRIMARY KEY,
  "document_id" text NOT NULL REFERENCES "site_content_document"("id") ON DELETE CASCADE,
  "version" integer NOT NULL,
  "content_json" text NOT NULL,
  "published_by" text,
  "published_at" timestamp DEFAULT now() NOT NULL,
  "source_version_id" text,
  CONSTRAINT "uq_site_content_version_document_version" UNIQUE ("document_id", "version")
);
CREATE TABLE IF NOT EXISTS "audit_log" (
  "id" text PRIMARY KEY,
  "actor_id" text NOT NULL,
  "action" text NOT NULL,
  "resource_type" text NOT NULL,
  "resource_id" text NOT NULL,
  "before_json" text,
  "after_json" text,
  "ip" text,
  "user_agent" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL DEFAULT 'test',
  "email" text NOT NULL DEFAULT 'test@test.com',
  "email_verified" boolean NOT NULL DEFAULT true,
  "image" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
`;

const ACTOR_A = 'actor-alpha';
const ACTOR_B = 'actor-beta';

function validSiteConfig(overrides = {}) {
  return {
    brandName: '\u6d4b\u8bd5\u54c1\u724c',
    logoImageAssetId: null,
    contactEmail: 'test@example.com',
    contactPhone: null,
    address: null,
    footerText: '\u9875\u811a',
    icpNumber: null,
    icpUrl: null,
    inquiryServices: [
      {
        id: 'ai-workflow',
        label: '\u4f01\u4e1a AI \u5de5\u4f5c\u6d41',
        sortOrder: 0,
      },
    ],
    ...overrides,
  };
}

async function resetDocument(key = 'site-config') {
  const d = db();
  await d.execute(
    sql`DELETE FROM "site_content_version" WHERE "document_id" IN (SELECT "id" FROM "site_content_document" WHERE "key" = ${key})`
  );
  await d.execute(
    sql`DELETE FROM "site_content_document" WHERE "key" = ${key}`
  );
}

describe(
  'Phase 1: site-content concurrency',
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
    });

    after(async () => {
      await closeDb();
      if (client && schemaCreated) {
        await dropTestSchema(client, TEST_SCHEMA);
      }
      if (client) await client.end();
    });

    it('1. two admins update draft with same version - exactly one wins', async () => {
      await resetDocument();
      const init = await getSiteContent('site-config');
      assert.equal(init.version, 0);

      const results = await runConcurrent(2, (i) =>
        updateSiteContentDraft({
          key: 'site-config',
          version: 0,
          content: validSiteConfig({ brandName: `\u54c1\u724c-${i}` }),
          actorId: i === 0 ? ACTOR_A : ACTOR_B,
        })
      );

      const { fulfilled, rejected } = summarize(results);
      assert.equal(fulfilled.length, 1, 'exactly one write succeeds');
      assert.equal(rejected.length, 1, 'exactly one write fails');
      assert.equal(errorCode(rejected[0]), 'VERSION_CONFLICT');
      const doc = await getSiteContent('site-config');
      assert.equal(doc.version, 1);
    });

    it('2. update draft and publish same version concurrently - one wins', async () => {
      await resetDocument();
      await getSiteContent('site-config');

      const results = await runConcurrent(2, (i) =>
        i === 0
          ? updateSiteContentDraft({
              key: 'site-config',
              version: 0,
              content: validSiteConfig({
                brandName: '\u8349\u7a3f\u66f4\u65b0',
              }),
              actorId: ACTOR_A,
            })
          : publishSiteContent({
              key: 'site-config',
              version: 0,
              actorId: ACTOR_B,
            })
      );

      const { fulfilled, rejected } = summarize(results);
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.equal(errorCode(rejected[0]), 'VERSION_CONFLICT');
      const doc = await getSiteContent('site-config');
      assert.equal(doc.version, 1);
    });

    it('3. two publishes concurrently - one wins', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      await updateSiteContentDraft({
        key: 'site-config',
        version: 0,
        content: validSiteConfig({ brandName: '\u53d1\u5e03\u524d' }),
        actorId: ACTOR_A,
      });

      const results = await runConcurrent(2, () =>
        publishSiteContent({ key: 'site-config', version: 1, actorId: ACTOR_A })
      );

      const { fulfilled, rejected } = summarize(results);
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.equal(errorCode(rejected[0]), 'VERSION_CONFLICT');
    });

    it('4. publish and rollback concurrently - one wins', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      await publishSiteContent({
        key: 'site-config',
        version: 0,
        actorId: ACTOR_A,
      });
      await updateSiteContentDraft({
        key: 'site-config',
        version: 1,
        content: validSiteConfig({ brandName: 'V2' }),
        actorId: ACTOR_A,
      });
      await publishSiteContent({
        key: 'site-config',
        version: 2,
        actorId: ACTOR_A,
      });
      await updateSiteContentDraft({
        key: 'site-config',
        version: 3,
        content: validSiteConfig({ brandName: 'V4' }),
        actorId: ACTOR_A,
      });

      const results = await runConcurrent(2, (i) =>
        i === 0
          ? publishSiteContent({
              key: 'site-config',
              version: 4,
              actorId: ACTOR_A,
            })
          : rollbackSiteContent({
              key: 'site-config',
              version: 4,
              sourceVersion: 1,
              actorId: ACTOR_B,
            })
      );

      const { fulfilled, rejected } = summarize(results);
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.equal(errorCode(rejected[0]), 'VERSION_CONFLICT');
    });

    it('5. two rollbacks to same historical version - one wins', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      await publishSiteContent({
        key: 'site-config',
        version: 0,
        actorId: ACTOR_A,
      });
      await updateSiteContentDraft({
        key: 'site-config',
        version: 1,
        content: validSiteConfig({ brandName: 'V2' }),
        actorId: ACTOR_A,
      });
      await publishSiteContent({
        key: 'site-config',
        version: 2,
        actorId: ACTOR_A,
      });

      const results = await runConcurrent(2, () =>
        rollbackSiteContent({
          key: 'site-config',
          version: 3,
          sourceVersion: 1,
          actorId: ACTOR_A,
        })
      );

      const { fulfilled, rejected } = summarize(results);
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.equal(errorCode(rejected[0]), 'VERSION_CONFLICT');
    });

    it('6. rollback with nonexistent source version throws NOT_FOUND', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      await publishSiteContent({
        key: 'site-config',
        version: 0,
        actorId: ACTOR_A,
      });

      await assert.rejects(
        () =>
          rollbackSiteContent({
            key: 'site-config',
            version: 1,
            sourceVersion: 999,
            actorId: ACTOR_A,
          }),
        (err) => err.code === 'NOT_FOUND'
      );
    });

    it('7. two concurrent first-time getOrCreate - no partial state', async () => {
      await resetDocument();
      const results = await runConcurrent(2, () =>
        getSiteContent('site-config')
      );
      const { fulfilled, rejected } = summarize(results);
      // Both succeed OR one fails with constraint violation (both are safe outcomes)
      // The key invariant: no partial document state exists
      assert.ok(fulfilled.length >= 1, 'at least one getOrCreate succeeds');
      for (const f of fulfilled) {
        assert.equal(f.value.version, 0);
      }
      // If one failed, it must be a clean error (not partial state)
      for (const r of rejected) {
        assert.ok(r.reason, 'rejection must have a reason');
      }
      // Final state: exactly one document exists
      const doc = await getSiteContent('site-config');
      assert.equal(doc.version, 0);
    });

    it('8. audit_log insert failure causes full rollback', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      const d = db();
      // Truncate existing rows so CHECK(false) can be added
      await d.execute(sql`DELETE FROM "audit_log"`);
      await d.execute(
        sql`ALTER TABLE "audit_log" ADD CONSTRAINT "force_fail" CHECK (false)`
      );

      await assert.rejects(() =>
        updateSiteContentDraft({
          key: 'site-config',
          version: 0,
          content: validSiteConfig({
            brandName: '\u4e0d\u5e94\u6301\u4e45\u5316',
          }),
          actorId: ACTOR_A,
        })
      );

      await d.execute(
        sql`ALTER TABLE "audit_log" DROP CONSTRAINT "force_fail"`
      );
      const doc = await getSiteContent('site-config');
      assert.equal(doc.version, 0, 'version must remain 0 after failed audit');
    });

    it('9. version insert but document pointer update fails - atomicity', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      const d = db();
      await d.execute(sql`
      CREATE OR REPLACE FUNCTION "fail_after_version"() RETURNS trigger AS $$
      BEGIN
        IF NEW."version" = 1 THEN
          RAISE EXCEPTION 'simulated pointer failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
      await d.execute(sql`
      CREATE TRIGGER "trg_fail_version"
      BEFORE UPDATE ON "site_content_document"
      FOR EACH ROW EXECUTE FUNCTION "fail_after_version"()
    `);

      await assert.rejects(() =>
        publishSiteContent({ key: 'site-config', version: 0, actorId: ACTOR_A })
      );

      await d.execute(
        sql`DROP TRIGGER IF EXISTS "trg_fail_version" ON "site_content_document"`
      );
      await d.execute(sql`DROP FUNCTION IF EXISTS "fail_after_version"()`);
      const doc = await getSiteContent('site-config');
      assert.equal(doc.version, 0);
      assert.equal(doc.publishedVersion, null);
    });

    it('10. public GET concurrent with publish - sees complete version', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      await publishSiteContent({
        key: 'site-config',
        version: 0,
        actorId: ACTOR_A,
      });
      await updateSiteContentDraft({
        key: 'site-config',
        version: 1,
        content: validSiteConfig({
          brandName: '\u65b0\u7248\u672c\u54c1\u724c',
        }),
        actorId: ACTOR_A,
      });

      const barrier = new Barrier(2);
      const [, readResult] = await Promise.all([
        (async () => {
          await barrier.wait();
          return publishSiteContent({
            key: 'site-config',
            version: 2,
            actorId: ACTOR_A,
          });
        })(),
        (async () => {
          await barrier.wait();
          try {
            return await getPublicSiteContent('site-config');
          } catch (e) {
            return { error: e.code };
          }
        })(),
      ]);

      if (readResult && !readResult.error) {
        const brand = readResult.content.brandName;
        // v1 publishes default content (brandName from defaultSiteContent),
        // v2 publishes the updated draft. Both are complete versions.
        const allowedBrands = [
          '\u6d4b\u8bd5\u54c1\u724c',
          '\u65b0\u7248\u672c\u54c1\u724c',
          '\u6d6e\u5149AIGC',
        ];
        assert.ok(
          allowedBrands.includes(brand),
          `public API returned unexpected content: ${brand}`
        );
      }
    });

    it('11. extreme Unicode, emoji, combining chars, dangerous URLs', async () => {
      await resetDocument();
      await getSiteContent('site-config');

      const extremeContent = validSiteConfig({
        brandName: '\u54c1\u724c\ud83c\udf89\u0301\u0302\u0303 \u6d4b\u8bd5',
        footerText: 'a'.repeat(200),
      });
      const result = await updateSiteContentDraft({
        key: 'site-config',
        version: 0,
        content: extremeContent,
        actorId: ACTOR_A,
      });
      assert.equal(result.version, 1);

      await assert.rejects(
        () =>
          updateSiteContentDraft({
            key: 'site-config',
            version: 1,
            content: validSiteConfig({ icpUrl: 'javascript:alert(1)' }),
            actorId: ACTOR_A,
          }),
        (err) => err.code === 'SITE_CONTENT_SCHEMA_INVALID'
      );
    });

    it('12. stale version save after another admin publishes - VERSION_CONFLICT', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      await publishSiteContent({
        key: 'site-config',
        version: 0,
        actorId: ACTOR_B,
      });

      await assert.rejects(
        () =>
          updateSiteContentDraft({
            key: 'site-config',
            version: 0,
            content: validSiteConfig({ brandName: '\u8fc7\u671f\u4fdd\u5b58' }),
            actorId: ACTOR_A,
          }),
        (err) => err.code === 'VERSION_CONFLICT'
      );
      const doc = await getSiteContent('site-config');
      assert.equal(doc.version, 1);
      assert.equal(doc.publishedVersion, 1);
    });

    it('publishedVersion always points to existing valid version', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      await publishSiteContent({
        key: 'site-config',
        version: 0,
        actorId: ACTOR_A,
      });
      const doc = await getSiteContent('site-config');
      assert.equal(doc.publishedVersion, 1);
      const versions = await listSiteContentVersions('site-config');
      const published = versions.find(
        (v) => v.version === doc.publishedVersion
      );
      assert.ok(
        published,
        'publishedVersion must point to existing version row'
      );
      assert.ok(published.content.brandName, 'version content must be valid');
    });

    it('version is monotonically increasing across operations', async () => {
      await resetDocument();
      await getSiteContent('site-config');
      const v1 = await updateSiteContentDraft({
        key: 'site-config',
        version: 0,
        content: validSiteConfig({ brandName: 'V1' }),
        actorId: ACTOR_A,
      });
      assert.equal(v1.version, 1);
      const v2 = await publishSiteContent({
        key: 'site-config',
        version: 1,
        actorId: ACTOR_A,
      });
      assert.equal(v2.version, 2);
      const v3 = await rollbackSiteContent({
        key: 'site-config',
        version: 2,
        sourceVersion: 2,
        actorId: ACTOR_A,
      });
      assert.equal(v3.version, 3);
      assert.ok(v1.version < v2.version && v2.version < v3.version);
    });
  }
);
