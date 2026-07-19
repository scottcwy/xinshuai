import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('media assets carry frozen ingress metadata in every schema dialect', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /originalName: .*original_name/);
    assert.match(schema, /mimeType: .*mime_type/);
    assert.match(schema, /sha256: .*sha256/);
    assert.match(schema, /createdBy: .*created_by/);
    assert.match(schema, /ownerUserId: .*owner_user_id/);
    assert.match(schema, /pendingExpiresAt: .*pending_expires_at/);
  }
});

test('PostgreSQL ingress tables expose idempotency, worker heartbeat, and capacity snapshot', async () => {
  const schema = await read('src/config/db/schema.postgres.ts');
  assert.match(schema, /export const mediaUploadRequest = table\(/);
  assert.match(schema, /endpointScope: .*endpoint_scope/);
  assert.match(schema, /idempotencyKey: .*idempotency_key/);
  assert.match(schema, /requestHash: .*request_hash/);
  assert.match(schema, /responseJson: .*response_json/);
  assert.match(schema, /expiresAt: .*expires_at/);
  assert.match(schema, /uq_media_upload_request_actor_endpoint_key/);
  assert.match(schema, /export const workerHeartbeat = table\(/);
  assert.match(schema, /workerName: .*worker_name/);
  assert.match(schema, /lastSeenAt: .*last_seen_at/);
  assert.match(schema, /export const storageCapacitySnapshot = table\(/);
  assert.match(schema, /publicAssetsBytes: .*public_assets_bytes/);
  assert.match(schema, /courseMediaBytes: .*course_media_bytes/);
  assert.match(schema, /attachmentsBytes: .*attachments_bytes/);
  assert.match(schema, /backupsBytes: .*backups_bytes/);
  assert.match(schema, /collectedAt: .*collected_at/);
});

test('media ingress migration adds metadata and operational tables without replacing old media rows', async () => {
  const migration = await read('drizzle/0007_media_ingress_model.sql');
  assert.match(
    migration,
    /ALTER TABLE "media_asset" ADD COLUMN "original_name"/
  );
  assert.match(migration, /ALTER TABLE "media_asset" ADD COLUMN "mime_type"/);
  assert.match(migration, /ALTER TABLE "media_asset" ADD COLUMN "sha256"/);
  assert.match(migration, /CREATE TABLE "media_upload_request"/);
  assert.match(migration, /CREATE TABLE "worker_heartbeat"/);
  assert.match(migration, /CREATE TABLE "storage_capacity_snapshot"/);
  assert.match(migration, /uq_media_upload_request_actor_endpoint_key/);
  assert.match(migration, /idx_media_upload_request_lease/);
  assert.match(migration, /idx_storage_capacity_collected/);
});

test('media model types include all new ingress entities', async () => {
  const schema = await read('src/config/db/schema.postgres.ts');
  assert.match(schema, /export type MediaUploadRequest =/);
  assert.match(schema, /export type WorkerHeartbeat =/);
  assert.match(schema, /export type StorageCapacitySnapshot =/);
});

test('media upload migration separates preflight identity from final file hash', async () => {
  const [schema, migration] = await Promise.all([
    read('src/config/db/schema.postgres.ts'),
    read('drizzle/0009_conscious_mikhail_rasputin.sql'),
  ]);
  assert.match(schema, /preflightHash: .*preflight_hash/);
  assert.match(migration, /ADD COLUMN "preflight_hash"/);
  assert.match(migration, /ALTER COLUMN "request_hash" DROP NOT NULL/);
});
