/**
 * Operations monitoring behavior against a real PostgreSQL.
 *
 * Verifies that the monitoring SQL aggregates (media jobs, worker heartbeat,
 * capacity snapshot, system alerts) match the real data, that alert
 * create/list/resolve semantics work against the DB, and that heartbeat
 * staleness recovers when a fresh heartbeat arrives.
 *
 * Uses an isolated throwaway schema (aggregates are global, so isolation is
 * required for exact assertions). Skips when DATABASE_URL is unset.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq, inArray } from 'drizzle-orm';

import {
  createTestClient,
  dropTestSchema,
  runConcurrent,
} from './helpers/concurrency.mjs';

const TEST_SCHEMA = `edge_test_ops_${Date.now().toString(36)}`;
let client;
let schemaCreated = false;

process.env.DATABASE_PROVIDER = 'postgres';
process.env.DB_SCHEMA = TEST_SCHEMA;
process.env.DB_SINGLETON_ENABLED = 'true';
process.env.DB_MAX_CONNECTIONS = '10';
process.env.AUTH_SECRET = 'test-secret-ops';

const { db, closeDb } = await import('../../src/core/db/index.ts');
const schema = await import('../../src/config/db/schema.ts');
const { getUuid } = await import('../../src/lib/hash.ts');

const RUN = `ops-${Date.now().toString(36)}`;
const ASSET_ID = `asset-${RUN}`;
const JOB_IDS = {
  pendingOld: `job-pending-old-${RUN}`,
  runningStuck: `job-running-stuck-${RUN}`,
  runningFresh: `job-running-fresh-${RUN}`,
  succeededRecent: `job-succeeded-recent-${RUN}`,
  succeededOld: `job-succeeded-old-${RUN}`,
  failedRecent: `job-failed-recent-${RUN}`,
  failedOld: `job-failed-old-${RUN}`,
};
const HEARTBEAT_NAME = 'media-worker';
const ALERT_IDS = {
  openCritical: `alert-open-critical-${RUN}`,
  openWarning: `alert-open-warning-${RUN}`,
  openInfo: `alert-open-info-${RUN}`,
  resolved: `alert-resolved-${RUN}`,
};
const AUDIT_ACTOR = `ops-auditor-${RUN}`;

const now = new Date('2026-08-04T12:00:00.000Z');
const old = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
const fresh = new Date(now.getTime() - 10 * 1000);
const veryStale = new Date(now.getTime() - 30 * 60 * 1000);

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
CREATE TABLE IF NOT EXISTS "media_asset" (
  "id" text PRIMARY KEY,
  "kind" text NOT NULL,
  "bucket_class" text NOT NULL,
  "title" text NOT NULL DEFAULT '',
  "source_key" text NOT NULL,
  "manifest_key" text,
  "original_name" text,
  "mime_type" text,
  "sha256" text,
  "created_by" text,
  "owner_user_id" text,
  "pending_expires_at" timestamp,
  "status" text NOT NULL,
  "error_code" text,
  "error_message" text,
  "duration_seconds" integer,
  "size_bytes" bigint,
  "deleted_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "media_job" (
  "id" text PRIMARY KEY,
  "asset_id" text NOT NULL REFERENCES "media_asset"("id"),
  "kind" text NOT NULL,
  "status" text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "lease_owner" text,
  "lease_expires_at" timestamp,
  "next_attempt_at" timestamp,
  "error_code" text,
  "error_message" text,
  "started_at" timestamp,
  "finished_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "worker_heartbeat" (
  "worker_name" text PRIMARY KEY,
  "worker_id" text NOT NULL,
  "last_seen_at" timestamp NOT NULL,
  "metadata_json" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "storage_capacity_snapshot" (
  "id" text PRIMARY KEY,
  "public_assets_bytes" bigint NOT NULL,
  "course_media_bytes" bigint NOT NULL,
  "attachments_bytes" bigint NOT NULL,
  "backups_bytes" bigint NOT NULL,
  "total_bytes" bigint NOT NULL,
  "collected_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "system_alert" (
  "id" text PRIMARY KEY,
  "type" text NOT NULL,
  "severity" text NOT NULL,
  "status" text NOT NULL DEFAULT 'open',
  "message" text NOT NULL,
  "detected_at" timestamp DEFAULT now() NOT NULL,
  "resolved_by" text REFERENCES "user"("id"),
  "resolved_at" timestamp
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
`;

async function seedFixture() {
  const database = db();
  await database.insert(schema.user).values({
    id: AUDIT_ACTOR,
    name: 'Ops Auditor',
    email: `ops-auditor-${RUN}@test.local`,
    emailVerified: true,
    isActive: true,
    image: null,
    utmSource: '',
    ip: '',
    locale: '',
  });
  await database.insert(schema.mediaAsset).values({
    id: ASSET_ID,
    kind: 'video',
    bucketClass: 'private-business',
    title: 'ops asset',
    sourceKey: `ops/${ASSET_ID}`,
    status: 'processing',
    createdAt: old,
    updatedAt: old,
  });
  await database.insert(schema.mediaJob).values([
    {
      id: JOB_IDS.pendingOld,
      assetId: ASSET_ID,
      kind: 'transcode',
      status: 'pending',
      createdAt: old,
      updatedAt: old,
    },
    {
      id: JOB_IDS.runningStuck,
      assetId: ASSET_ID,
      kind: 'transcode',
      status: 'running',
      leaseExpiresAt: veryStale,
      startedAt: veryStale,
      createdAt: old,
      updatedAt: veryStale,
    },
    {
      id: JOB_IDS.runningFresh,
      assetId: ASSET_ID,
      kind: 'transcode',
      status: 'running',
      leaseExpiresAt: new Date(now.getTime() + 5 * 60 * 1000),
      startedAt: fresh,
      createdAt: fresh,
      updatedAt: fresh,
    },
    {
      id: JOB_IDS.succeededRecent,
      assetId: ASSET_ID,
      kind: 'transcode',
      status: 'succeeded',
      startedAt: fresh,
      finishedAt: fresh,
      createdAt: fresh,
      updatedAt: fresh,
    },
    {
      id: JOB_IDS.succeededOld,
      assetId: ASSET_ID,
      kind: 'transcode',
      status: 'succeeded',
      startedAt: old,
      finishedAt: old,
      createdAt: old,
      updatedAt: old,
    },
    {
      id: JOB_IDS.failedRecent,
      assetId: ASSET_ID,
      kind: 'transcode',
      status: 'failed',
      errorCode: 'TEST_FAIL',
      createdAt: fresh,
      updatedAt: fresh,
    },
    {
      id: JOB_IDS.failedOld,
      assetId: ASSET_ID,
      kind: 'transcode',
      status: 'failed',
      errorCode: 'TEST_FAIL',
      createdAt: old,
      updatedAt: old,
    },
  ]);
  await database.insert(schema.workerHeartbeat).values({
    workerName: HEARTBEAT_NAME,
    workerId: `worker-${RUN}`,
    lastSeenAt: veryStale,
    createdAt: old,
    updatedAt: veryStale,
  });
  await database.insert(schema.storageCapacitySnapshot).values([
    {
      id: `snap-old-${RUN}`,
      publicAssetsBytes: 1,
      courseMediaBytes: 2,
      attachmentsBytes: 3,
      backupsBytes: 4,
      totalBytes: 10,
      collectedAt: old,
    },
    {
      id: `snap-new-${RUN}`,
      publicAssetsBytes: 10,
      courseMediaBytes: 20,
      attachmentsBytes: 30,
      backupsBytes: 40,
      totalBytes: 100,
      collectedAt: now,
    },
  ]);
  await database.insert(schema.systemAlert).values([
    {
      id: ALERT_IDS.openCritical,
      type: 'media_failure',
      severity: 'critical',
      status: 'open',
      message: 'critical open',
      detectedAt: new Date(now.getTime() - 1000),
    },
    {
      id: ALERT_IDS.openWarning,
      type: 'worker_heartbeat',
      severity: 'warning',
      status: 'open',
      message: 'warning open',
      detectedAt: new Date(now.getTime() - 2000),
    },
    {
      id: ALERT_IDS.openInfo,
      type: 'backup_failure',
      severity: 'info',
      status: 'open',
      message: 'info open',
      detectedAt: new Date(now.getTime() - 3000),
    },
    {
      id: ALERT_IDS.resolved,
      type: 'capacity_threshold',
      severity: 'critical',
      status: 'resolved',
      message: 'resolved',
      detectedAt: new Date(now.getTime() - 4000),
      resolvedAt: now,
      resolvedBy: null,
    },
  ]);
}

describe(
  'edge operations monitoring behavior',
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
      await seedFixture();
    });

    after(async () => {
      await closeDb();
      if (client && schemaCreated) await dropTestSchema(client, TEST_SCHEMA);
      if (client) await client.end();
    });
    it('media job SQL aggregates: status counts, last 24h, stuck, failed', async () => {
      const { collectOperationsStatus } =
        await import('../../src/modules/operations/monitoring-service.ts');
      const status = await collectOperationsStatus(now);
      assert.equal(status.media.ok, true);
      assert.deepEqual(status.media.data.statusCounts, {
        pending: 1,
        running: 2,
        succeeded: 2,
        failed: 2,
      });
      assert.deepEqual(status.media.data.last24h, {
        pending: 0,
        running: 1,
        succeeded: 1,
        failed: 1,
      });
      assert.equal(
        status.media.data.stuckCount,
        1,
        'only the expired-lease running job is stuck'
      );
      assert.equal(status.media.data.failedCount, 2);
    });

    it('media detail returns serialized stuck/failed lists capped at 20', async () => {
      const { collectMediaOperationsDetail } =
        await import('../../src/modules/operations/monitoring-service.ts');
      const detail = await collectMediaOperationsDetail(now);
      assert.deepEqual(
        detail.stuckJobs.map((job) => job.id),
        [JOB_IDS.runningStuck]
      );
      const failedIds = detail.failedJobs.map((job) => job.id).sort();
      assert.deepEqual(
        failedIds,
        [JOB_IDS.failedOld, JOB_IDS.failedRecent].sort()
      );
      assert.ok(detail.stuckJobs.length <= 20);
      assert.ok(detail.failedJobs.length <= 20);
      for (const job of detail.failedJobs) {
        assert.equal(typeof job.errorCode, 'string');
        assert.equal(typeof job.status, 'string');
      }
    });

    it('worker heartbeat staleness flips to recovered when a fresh heartbeat arrives', async () => {
      const { collectOperationsStatus } =
        await import('../../src/modules/operations/monitoring-service.ts');
      const stale = await collectOperationsStatus(now);
      assert.equal(stale.worker.data.present, true);
      assert.equal(
        stale.worker.data.stale,
        true,
        '30-min-old heartbeat must be stale'
      );

      await db()
        .update(schema.workerHeartbeat)
        .set({ lastSeenAt: fresh, updatedAt: fresh })
        .where(eq(schema.workerHeartbeat.workerName, HEARTBEAT_NAME));
      const recovered = await collectOperationsStatus(now);
      assert.equal(
        recovered.worker.data.stale,
        false,
        'fresh heartbeat must recover'
      );
    });

    it('capacity snapshot picks the latest row and computes ratios', async () => {
      const { collectOperationsStatus } =
        await import('../../src/modules/operations/monitoring-service.ts');
      const status = await collectOperationsStatus(now);
      assert.equal(status.capacity.ok, true);
      assert.equal(status.capacity.data.present, true);
      assert.equal(status.capacity.data.collectedAt, now.toISOString());
      assert.equal(status.capacity.data.publicAssetsBytes, 10);
      assert.equal(status.capacity.data.courseMediaBytes, 20);
      assert.equal(status.capacity.data.attachmentsBytes, 30);
      assert.equal(status.capacity.data.backupsBytes, 40);
      assert.equal(status.capacity.data.businessBytes, 60);
      assert.equal(status.capacity.data.totalBytes, 100);
      assert.equal(status.capacity.data.stale, false);
      assert.equal(typeof status.capacity.data.totalRatio, 'number');
      assert.equal(typeof status.capacity.data.warningRatio, 'number');
      assert.equal(typeof status.capacity.data.blockRatio, 'number');
    });

    it('alerts aggregate open counts by severity and recent list order', async () => {
      const { collectOperationsStatus } =
        await import('../../src/modules/operations/monitoring-service.ts');
      const status = await collectOperationsStatus(now);
      assert.equal(status.alerts.ok, true);
      assert.deepEqual(status.alerts.data.openBySeverity, {
        info: 1,
        warning: 1,
        critical: 1,
      });
      assert.equal(status.alerts.data.openTotal, 3);
      assert.equal(status.alerts.data.recent.length, 3);
      assert.equal(status.alerts.data.recent[0].id, ALERT_IDS.openCritical);
      assert.equal(status.alerts.data.recent[2].id, ALERT_IDS.openInfo);
    });

    it('alert service validates types/severity/message and rejects unknown values', async () => {
      const { createSystemAlert } =
        await import('../../src/modules/alerts/service.ts');
      await assert.rejects(
        () =>
          createSystemAlert({
            type: 'not_a_type',
            severity: 'critical',
            message: 'x',
          }),
        (err) => err.code === 'ALERT_INVALID'
      );
      await assert.rejects(
        () =>
          createSystemAlert({
            type: 'media_failure',
            severity: 'severe',
            message: 'x',
          }),
        (err) => err.code === 'ALERT_INVALID'
      );
      await assert.rejects(
        () =>
          createSystemAlert({
            type: 'media_failure',
            severity: 'critical',
            message: '',
          }),
        (err) => err.code === 'ALERT_INVALID'
      );
    });

    it('alert list filters by status/severity/type and paginates', async () => {
      const { listSystemAlerts } =
        await import('../../src/modules/alerts/service.ts');
      const all = await listSystemAlerts({
        page: 1,
        pageSize: 10,
        filters: {
          status: null,
          severity: null,
          type: null,
          from: null,
          to: null,
        },
      });
      assert.equal(all.total, 4);

      const open = await listSystemAlerts({
        page: 1,
        pageSize: 10,
        filters: {
          status: 'open',
          severity: null,
          type: null,
          from: null,
          to: null,
        },
      });
      assert.equal(open.total, 3);
      assert.ok(open.items.every((item) => item.status === 'open'));

      const critical = await listSystemAlerts({
        page: 1,
        pageSize: 10,
        filters: {
          status: null,
          severity: 'critical',
          type: null,
          from: null,
          to: null,
        },
      });
      assert.equal(critical.total, 2);

      const typed = await listSystemAlerts({
        page: 1,
        pageSize: 10,
        filters: {
          status: null,
          severity: null,
          type: 'worker_heartbeat',
          from: null,
          to: null,
        },
      });
      assert.equal(typed.total, 1);
      assert.equal(typed.items[0].id, ALERT_IDS.openWarning);

      const page1 = await listSystemAlerts({
        page: 1,
        pageSize: 2,
        filters: {
          status: null,
          severity: null,
          type: null,
          from: null,
          to: null,
        },
      });
      assert.equal(page1.items.length, 2);
    });

    it('resolve transitions open -> resolved, writes audit once, and is idempotent', async () => {
      const { createSystemAlert, resolveSystemAlert } =
        await import('../../src/modules/alerts/service.ts');
      const auditBefore = await db()
        .select({ id: schema.auditLog.id })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, 'alert.resolve'));
      const beforeCount = auditBefore.length;

      const created = await createSystemAlert({
        type: 'media_failure',
        severity: 'warning',
        message: 'resolve-me',
        detectedAt: now,
      });
      const resolved = await resolveSystemAlert({
        alertId: created.id,
        resolvedBy: AUDIT_ACTOR,
        now: new Date(now.getTime() + 5000),
      });
      assert.equal(resolved.status, 'resolved');
      assert.equal(resolved.resolvedBy, AUDIT_ACTOR);
      assert.ok(resolved.resolvedAt);

      const again = await resolveSystemAlert({
        alertId: created.id,
        resolvedBy: AUDIT_ACTOR,
        now: new Date(now.getTime() + 6000),
      });
      assert.equal(again.status, 'resolved');

      const auditAfter = await db()
        .select({ id: schema.auditLog.id })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, 'alert.resolve'));
      assert.equal(
        auditAfter.length,
        beforeCount + 1,
        'resolve must audit exactly once'
      );

      await assert.rejects(
        () =>
          resolveSystemAlert({
            alertId: 'missing-alert-id',
            resolvedBy: AUDIT_ACTOR,
          }),
        (err) => err.code === 'NOT_FOUND'
      );
    });

    it('concurrent resolve of the same alert produces exactly one audit row', async () => {
      const { createSystemAlert, resolveSystemAlert } =
        await import('../../src/modules/alerts/service.ts');
      const created = await createSystemAlert({
        type: 'backup_failure',
        severity: 'critical',
        message: 'concurrent resolve',
        detectedAt: now,
      });
      const results = await runConcurrent(2, () =>
        resolveSystemAlert({ alertId: created.id, resolvedBy: AUDIT_ACTOR })
      );
      assert.equal(
        results.filter((r) => r.status === 'fulfilled').length,
        2,
        'both resolves return the resolved alert'
      );
      const audits = await db()
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, 'alert.resolve'));
      assert.equal(
        audits.filter((row) => row.resourceId === created.id).length,
        1,
        'concurrent resolves must audit exactly once'
      );
    });
  }
);
