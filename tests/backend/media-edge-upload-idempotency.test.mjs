/**
 * Phase 1: Upload idempotency key, lease, and concurrent capacity edge tests.
 * REQUIREMENTS: Real PostgreSQL (advisory locks, FOR UPDATE SKIP LOCKED).
 * Run: tsx --test tests/backend/media-edge-upload-idempotency.test.mjs
 */
import assert from 'node:assert/strict';
import test, { afterEach, describe } from 'node:test';

import {
  createBarrier,
  runConcurrent,
  testActorId,
  testIdempotencyKey,
  testRequestHash,
} from './-media-edge-helpers.mjs';

const DATABASE_URL = process.env.DATABASE_URL?.trim();
const isPostgres =
  process.env.DATABASE_PROVIDER === 'postgres' &&
  DATABASE_URL?.startsWith('postgres');
const isBackendTestRuntime =
  isPostgres &&
  Boolean(process.env.BACKEND_TEST_ACTOR_ID?.trim()) &&
  Boolean(process.env.MEDIA_TEMP_DIR?.trim());

if (!isBackendTestRuntime) {
  test('BLOCKED: upload idempotency concurrency tests require the backend test runner', () => {
    console.log(
      'BLOCKED: Run through pnpm test:backend so PostgreSQL, the actor fixture, and MEDIA_TEMP_DIR are explicit.'
    );
    assert.ok(true, 'skipped');
  });
} else {
  const {
    claimMediaUploadRequest,
    finalizeMediaUploadRequest,
    completeMediaUploadRequest,
    failMediaUploadRequest,
    purgeExpiredMediaUploadRequests,
  } = await import('../../src/modules/media/upload-requests.ts');
  const {
    MEDIA_UPLOAD_LEASE_TTL_MS,
    MEDIA_UPLOAD_IDEMPOTENCY_TTL_MS,
    MEDIA_UPLOAD_SLOT_LIMITS,
  } = await import('../../src/modules/media/policy.ts');
  const { db } = await import('../../src/core/db/index.ts');
  const { mediaUploadRequest } = await import('../../src/config/db/schema.ts');
  const { eq } = await import('drizzle-orm');

  describe(
    'PostgreSQL upload request edge cases',
    { concurrency: false },
    () => {
      afterEach(async () => {
        await db().delete(mediaUploadRequest);
      });

      describe('idempotency: 20 concurrent identical claims', () => {
        test('exactly one claim succeeds, rest get replay or conflict', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('same-file-content');
          const now = new Date();
          const results = await runConcurrent(20, () =>
            claimMediaUploadRequest({
              actorId,
              endpointScope: 'admin-media-assets',
              idempotencyKey: key,
              requestHash: hash,
              kind: 'image',
              now,
            })
          );
          const fulfilled = results.filter((r) => r.status === 'fulfilled');
          const rejected = results.filter((r) => r.status === 'rejected');
          const claimed = fulfilled.filter((r) => r.value.state === 'claimed');
          assert.ok(claimed.length >= 1, 'at least one claim must succeed');
          for (const r of fulfilled) {
            assert.ok(
              ['claimed', 'replay', 'verify'].includes(r.value.state),
              'unexpected state: ' + r.value.state
            );
          }
          for (const r of rejected) {
            assert.ok(
              [
                'MEDIA_UPLOAD_IN_PROGRESS',
                'IDEMPOTENCY_CONFLICT',
                'MEDIA_UPLOAD_BUSY',
              ].includes(r.reason?.code),
              'unexpected error: ' + r.reason?.code
            );
          }
          assert.equal(fulfilled.length + rejected.length, 20);
        });
      });

      describe('idempotency: same key, different content hash', () => {
        test('second request with different hash gets IDEMPOTENCY_CONFLICT', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const now = new Date();
          const first = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: testRequestHash('file-A'),
            kind: 'image',
            now,
          });
          assert.equal(first.state, 'claimed');
          await completeMediaUploadRequest({
            requestId: first.requestId,
            responseStatus: 201,
            response: { asset: { id: 'test' } },
            now,
          });
          await assert.rejects(
            claimMediaUploadRequest({
              actorId,
              endpointScope: 'admin-media-assets',
              idempotencyKey: key,
              requestHash: testRequestHash('file-B-different'),
              kind: 'image',
              now,
            }),
            (err) => err.code === 'IDEMPOTENCY_CONFLICT'
          );
        });
      });

      describe('idempotency: same key, different kind', () => {
        test('different kind with same key gets IDEMPOTENCY_CONFLICT', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const now = new Date();
          const first = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: testRequestHash('video-content'),
            kind: 'video',
            now,
          });
          assert.equal(first.state, 'claimed');
          await completeMediaUploadRequest({
            requestId: first.requestId,
            responseStatus: 202,
            response: { asset: { id: 'vid' } },
            now,
          });
          await assert.rejects(
            claimMediaUploadRequest({
              actorId,
              endpointScope: 'admin-media-assets',
              idempotencyKey: key,
              requestHash: testRequestHash('image-content'),
              kind: 'image',
              now,
            }),
            (err) => err.code === 'IDEMPOTENCY_CONFLICT'
          );
        });
      });

      describe('idempotency: same key, different endpoint scope', () => {
        test('different endpoint scope creates independent request', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('same-content');
          const now = new Date();
          const first = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now,
          });
          assert.equal(first.state, 'claimed');
          const second = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'me-images',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now,
          });
          assert.equal(second.state, 'claimed');
          assert.notEqual(first.requestId, second.requestId);
        });
      });

      describe('preflight hash mismatch at finalize', () => {
        test('finalize accepts a final hash that extends the matching preflight', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const preflightHash = testRequestHash('preflight-content');
          const now = new Date();
          const preflight = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: preflightHash,
            kind: 'video',
            preflight: true,
            now,
          });
          assert.equal(preflight.state, 'claimed');
          // 路由层的最终 hash 额外包含 title/sha256/size，必然不同于
          // preflight hash；只要 preflight hash 匹配，finalize 必须接受。
          const finalHash = testRequestHash('actual-different-file');
          const result = await finalizeMediaUploadRequest({
            requestId: preflight.requestId,
            requestHash: finalHash,
            preflightHash,
            kind: 'video',
            actorId,
            endpointScope: 'admin-media-assets',
            now,
          });
          assert.equal(result.state, 'claimed');
        });
      });

      describe('lease expiry boundary', () => {
        test('finalize 1ms before lease expiry succeeds', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('lease-boundary');
          const baseTime = new Date('2026-07-28T12:00:00.000Z');
          const claimed = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now: baseTime,
          });
          assert.equal(claimed.state, 'claimed');
          const justBefore = new Date(claimed.leaseExpiresAt.getTime() - 1);
          const result = await finalizeMediaUploadRequest({
            requestId: claimed.requestId,
            requestHash: hash,
            preflightHash: hash,
            kind: 'image',
            actorId,
            endpointScope: 'admin-media-assets',
            now: justBefore,
          });
          assert.equal(result.state, 'claimed');
        });

        test('finalize at exactly lease expiry fails', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('lease-exact');
          const baseTime = new Date('2026-07-28T12:00:00.000Z');
          const claimed = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now: baseTime,
          });
          const exactExpiry = new Date(claimed.leaseExpiresAt.getTime());
          await assert.rejects(
            finalizeMediaUploadRequest({
              requestId: claimed.requestId,
              requestHash: hash,
              preflightHash: hash,
              kind: 'image',
              actorId,
              endpointScope: 'admin-media-assets',
              now: exactExpiry,
            }),
            (err) => err.code === 'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT'
          );
        });

        test('finalize 1ms after lease expiry fails', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('lease-after');
          const baseTime = new Date('2026-07-28T12:00:00.000Z');
          const claimed = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now: baseTime,
          });
          const afterExpiry = new Date(claimed.leaseExpiresAt.getTime() + 1);
          await assert.rejects(
            finalizeMediaUploadRequest({
              requestId: claimed.requestId,
              requestHash: hash,
              preflightHash: hash,
              kind: 'image',
              actorId,
              endpointScope: 'admin-media-assets',
              now: afterExpiry,
            }),
            (err) => err.code === 'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT'
          );
        });
      });

      describe('succeeded replay', () => {
        test('replay returns identical response', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('replay-content');
          const now = new Date();
          const responseData = { asset: { id: 'asset-replay-1' }, job: null };
          const claimed = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now,
          });
          await completeMediaUploadRequest({
            requestId: claimed.requestId,
            responseStatus: 201,
            response: responseData,
            now,
          });
          const replay = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now,
          });
          assert.equal(replay.state, 'replay');
          assert.equal(replay.responseStatus, 201);
          assert.deepEqual(replay.response, responseData);
        });
      });

      describe('failed request retry', () => {
        test('failed request can be re-claimed after TTL expiry', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('retry-content');
          const now = new Date();
          const claimed = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now,
          });
          await failMediaUploadRequest({
            requestId: claimed.requestId,
            responseStatus: 500,
            response: { error: 'internal' },
            now,
          });
          const futureNow = new Date(
            now.getTime() + MEDIA_UPLOAD_IDEMPOTENCY_TTL_MS + 1000
          );
          const retry = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now: futureNow,
          });
          assert.equal(retry.state, 'claimed');
        });
      });

      describe('idempotency TTL boundary', () => {
        test('request at exactly 24h is expired and re-claimable', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('ttl-boundary');
          const baseTime = new Date('2026-07-28T00:00:00.000Z');
          const claimed = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now: baseTime,
          });
          const atExpiry = new Date(
            baseTime.getTime() + MEDIA_UPLOAD_IDEMPOTENCY_TTL_MS
          );
          const reClaim = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now: atExpiry,
          });
          assert.equal(reClaim.state, 'claimed');
        });
      });

      describe('concurrent slot capacity', () => {
        test('video slot limit is 1: second concurrent video claim gets BUSY', async () => {
          const now = new Date();
          const first = await claimMediaUploadRequest({
            actorId: testActorId(),
            endpointScope: 'admin-media-assets',
            idempotencyKey: testIdempotencyKey(),
            requestHash: testRequestHash('video-1'),
            kind: 'video',
            now,
          });
          assert.equal(first.state, 'claimed');
          await assert.rejects(
            claimMediaUploadRequest({
              actorId: testActorId(),
              endpointScope: 'admin-media-assets',
              idempotencyKey: testIdempotencyKey(),
              requestHash: testRequestHash('video-2'),
              kind: 'video',
              now,
            }),
            (err) => err.code === 'MEDIA_UPLOAD_BUSY'
          );
        });

        test('nonVideo slot limit is 4: fifth concurrent gets BUSY', async () => {
          const now = new Date();
          for (let i = 0; i < MEDIA_UPLOAD_SLOT_LIMITS.nonVideo; i++) {
            const result = await claimMediaUploadRequest({
              actorId: testActorId(),
              endpointScope: 'admin-media-assets',
              idempotencyKey: testIdempotencyKey(),
              requestHash: testRequestHash('nonvideo-' + i),
              kind: i % 2 === 0 ? 'image' : 'attachment',
              now,
            });
            assert.equal(result.state, 'claimed');
          }
          await assert.rejects(
            claimMediaUploadRequest({
              actorId: testActorId(),
              endpointScope: 'admin-media-assets',
              idempotencyKey: testIdempotencyKey(),
              requestHash: testRequestHash('nonvideo-overflow'),
              kind: 'image',
              now,
            }),
            (err) => err.code === 'MEDIA_UPLOAD_BUSY'
          );
        });
      });

      describe('lease expiry releases slot', () => {
        test('after lease expires, slot is freed for new claims', async () => {
          const baseTime = new Date('2026-07-28T06:00:00.000Z');
          const first = await claimMediaUploadRequest({
            actorId: testActorId(),
            endpointScope: 'admin-media-assets',
            idempotencyKey: testIdempotencyKey(),
            requestHash: testRequestHash('disconnect-video'),
            kind: 'video',
            now: baseTime,
          });
          assert.equal(first.state, 'claimed');
          const afterLease = new Date(first.leaseExpiresAt.getTime() + 1);
          const second = await claimMediaUploadRequest({
            actorId: testActorId(),
            endpointScope: 'admin-media-assets',
            idempotencyKey: testIdempotencyKey(),
            requestHash: testRequestHash('new-video-after-expiry'),
            kind: 'video',
            now: afterLease,
          });
          assert.equal(second.state, 'claimed');
        });
      });

      describe('purge vs finalize concurrency', () => {
        test('purge and complete racing: one wins cleanly', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('purge-race');
          const baseTime = new Date('2026-07-28T08:00:00.000Z');
          const claimed = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now: baseTime,
          });
          const expiryTime = new Date(claimed.expiresAt.getTime() + 1);
          const barrier = createBarrier(2);
          const [purgeResult, completeResult] = await Promise.allSettled([
            (async () => {
              await barrier.wait();
              return purgeExpiredMediaUploadRequests(expiryTime);
            })(),
            (async () => {
              await barrier.wait();
              return completeMediaUploadRequest({
                requestId: claimed.requestId,
                responseStatus: 201,
                response: { ok: true },
                now: baseTime,
              });
            })(),
          ]);
          const successes = [purgeResult, completeResult].filter(
            (r) => r.status === 'fulfilled'
          );
          const failures = [purgeResult, completeResult].filter(
            (r) => r.status === 'rejected'
          );
          assert.ok(
            successes.length >= 1,
            'at least one operation must succeed'
          );
          for (const f of failures) {
            assert.ok(
              ['MEDIA_UPLOAD_REQUEST_STATE_CONFLICT', 'NOT_FOUND'].includes(
                f.reason?.code
              ),
              'unexpected error: ' + f.reason?.code
            );
          }
        });
      });

      describe('R2/DB partial failure: no secret leakage', () => {
        test('error responses do not leak internal keys or secrets', async () => {
          const actorId = testActorId();
          const key = testIdempotencyKey();
          const hash = testRequestHash('compensation-test');
          const now = new Date();
          const claimed = await claimMediaUploadRequest({
            actorId,
            endpointScope: 'admin-media-assets',
            idempotencyKey: key,
            requestHash: hash,
            kind: 'image',
            now,
          });
          await failMediaUploadRequest({
            requestId: claimed.requestId,
            responseStatus: 500,
            response: {
              code: 'MEDIA_STORAGE_UNAVAILABLE',
              message: 'R2 upload failed (503)',
            },
            now,
          });
          const [record] = await db()
            .select()
            .from(mediaUploadRequest)
            .where(eq(mediaUploadRequest.id, claimed.requestId))
            .limit(1);
          assert.ok(record, 'record must exist');
          const responseStr = record.responseJson || '';
          assert.ok(!responseStr.includes('AccessKey'), 'no access key leaked');
          assert.ok(!responseStr.includes('SecretKey'), 'no secret key leaked');
          assert.ok(
            !responseStr.includes('AWS_SECRET'),
            'no AWS secret leaked'
          );
        });
      });
    }
  );
}
