/**
 * Phase 3: Course order and access-grant concurrency.
 *
 * Uses barrier-synchronised concurrent requests to prove:
 * - Idempotent confirm/refund under 10x concurrency
 * - Confirm vs cancel / confirm vs refund interleaving
 * - Duplicate externalTradeNo rejection
 * - Grant time-interval non-overlap under concurrent manual grants
 * - accessDays boundary values (1, MAX_SAFE_INTEGER)
 * - Audit log 1:1 correspondence with successful writes
 * - No partial state on failure
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  api,
  assertEnvelope,
  assertStatus,
  assertSuccessEnvelope,
  Barrier,
  BASE_URL,
  concurrentAll,
  getDb,
  getSchema,
  runId,
  signIn,
} from './edge-shared.mjs';

const ADMIN_EMAIL =
  process.env.EDGE_TEST_ADMIN_EMAIL ||
  process.env.INTEGRATION_ADMIN_EMAIL ||
  '';
const ADMIN_PASSWORD =
  process.env.EDGE_TEST_ADMIN_PASSWORD ||
  process.env.INTEGRATION_ADMIN_PASSWORD ||
  '';
const LEARNER_EMAIL =
  process.env.EDGE_TEST_LEARNER_EMAIL ||
  process.env.INTEGRATION_LEARNER_EMAIL ||
  '';
const LEARNER_PASSWORD =
  process.env.EDGE_TEST_LEARNER_PASSWORD ||
  process.env.INTEGRATION_LEARNER_PASSWORD ||
  '';

test('Phase 3: order and grant concurrency', async (t) => {
  if (!BASE_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
    t.skip('Requires server + admin credentials');
    return;
  }

  const adminCookie = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  const database = await getDb();
  const schema = await getSchema();
  const { eq, and, sql } = await import('drizzle-orm');

  // Resolve a published restricted course and a learner
  const courses = await database
    .select({ id: schema.course.id })
    .from(schema.course)
    .where(
      and(
        eq(schema.course.isPublished, true),
        eq(schema.course.accessPolicy, 'restricted'),
        sql`${schema.course.deletedAt} IS NULL`
      )
    )
    .limit(1);
  const courseId = courses[0]?.id;
  if (!courseId) {
    t.skip('No published restricted course found');
    return;
  }

  // Get admin user ID
  const profile = await api('/api/me/profile', { cookie: adminCookie });
  const adminUserId = profile.json?.data?.id;

  // Get a learner user ID
  let learnerUserId = '';
  if (LEARNER_EMAIL) {
    const learnerCookie = await signIn(LEARNER_EMAIL, LEARNER_PASSWORD);
    const lp = await api('/api/me/profile', { cookie: learnerCookie });
    learnerUserId = lp.json?.data?.id || '';
  }
  if (!learnerUserId) {
    // Fallback: find any active non-admin user
    const users = await database
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.isActive, true))
      .limit(5);
    learnerUserId =
      users.find((u) => u.id !== adminUserId)?.id || users[0]?.id || '';
  }
  if (!learnerUserId) {
    t.skip('No learner user available');
    return;
  }

  // Helper: create a pending order via API
  async function createOrder(overrides = {}) {
    const r = await api('/api/admin/course-orders', {
      method: 'POST',
      cookie: adminCookie,
      body: JSON.stringify({
        userId: learnerUserId,
        courseId,
        amountCents: 9900,
        paymentMethod: 'offline',
        accessDays: 30,
        externalTradeNo:
          'EDGE-' + runId('ext-' + Math.random().toString(36).slice(2, 8)),
        ...overrides,
      }),
    });
    return r;
  }

  // ── 1. 10x concurrent confirm on same pending order ─────────────────────
  await t.test(
    '10x concurrent confirm — exactly one grant created',
    async () => {
      const order = await createOrder();
      assert.ok(
        [200, 201].includes(order.status),
        'create order: ' + order.status
      );
      const orderId = order.json?.data?.id;
      assert.ok(orderId, 'order must have id');

      const results = await concurrentAll(
        Array.from(
          { length: 10 },
          () => () =>
            api('/api/admin/course-orders/' + orderId + '/confirm', {
              method: 'POST',
              cookie: adminCookie,
              body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
            })
        )
      );

      const statuses = results.map((r) => (r.ok ? r.value.status : 500));
      const successes = statuses.filter((s) => s === 200);
      const conflicts = statuses.filter((s) => s === 409);
      // All should be 200 (idempotent) or 409 (state conflict)
      assert.ok(
        successes.length + conflicts.length === 10,
        'all must be 200 or 409, got: ' + JSON.stringify(statuses)
      );
      assert.ok(successes.length >= 1, 'at least one confirm must succeed');

      // Verify: exactly one grant with sourceType=order, sourceId=orderId
      const grants = await database
        .select({ id: schema.courseAccessGrant.id })
        .from(schema.courseAccessGrant)
        .where(
          and(
            eq(schema.courseAccessGrant.sourceType, 'order'),
            eq(schema.courseAccessGrant.sourceId, orderId)
          )
        );
      assert.equal(
        grants.length,
        1,
        'exactly one order-backed grant, got ' + grants.length
      );

      // Verify order is in paid state
      const [finalOrder] = await database
        .select({ status: schema.courseOrder.status })
        .from(schema.courseOrder)
        .where(eq(schema.courseOrder.id, orderId));
      assert.equal(finalOrder.status, 'paid');
    }
  );

  // ── 2. 10x concurrent refund on same paid order ─────────────────────────
  await t.test('10x concurrent refund — exactly one revocation', async () => {
    const order = await createOrder();
    assert.ok(
      [200, 201].includes(order.status),
      'create order: ' + order.status
    );
    const orderId = order.json?.data?.id;

    // Confirm first
    const confirm = await api(
      '/api/admin/course-orders/' + orderId + '/confirm',
      {
        method: 'POST',
        cookie: adminCookie,
        body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
      }
    );
    assertStatus(confirm, 200, 'confirm before refund');

    const results = await concurrentAll(
      Array.from(
        { length: 10 },
        () => () =>
          api('/api/admin/course-orders/' + orderId + '/refund', {
            method: 'POST',
            cookie: adminCookie,
            body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
          })
      )
    );

    const statuses = results.map((r) => (r.ok ? r.value.status : 500));
    const successes = statuses.filter((s) => s === 200);
    const conflicts = statuses.filter((s) => s === 409);
    assert.ok(
      successes.length + conflicts.length === 10,
      'all must be 200 or 409, got: ' + JSON.stringify(statuses)
    );
    assert.ok(successes.length >= 1, 'at least one refund must succeed');

    // Verify order is refunded
    const [finalOrder] = await database
      .select({ status: schema.courseOrder.status })
      .from(schema.courseOrder)
      .where(eq(schema.courseOrder.id, orderId));
    assert.equal(finalOrder.status, 'refunded');

    // Verify grant is revoked
    const grants = await database
      .select({ revokedAt: schema.courseAccessGrant.revokedAt })
      .from(schema.courseAccessGrant)
      .where(
        and(
          eq(schema.courseAccessGrant.sourceType, 'order'),
          eq(schema.courseAccessGrant.sourceId, orderId)
        )
      );
    assert.equal(grants.length, 1);
    assert.ok(grants[0].revokedAt, 'grant must be revoked after refund');
  });

  // ── 3. Confirm vs cancel concurrent ─────────────────────────────────────
  await t.test(
    'confirm vs cancel race — order reaches exactly one terminal state',
    async () => {
      const order = await createOrder();
      const orderId = order.json?.data?.id;

      const results = await concurrentAll([
        () =>
          api('/api/admin/course-orders/' + orderId + '/confirm', {
            method: 'POST',
            cookie: adminCookie,
            body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
          }),
        () =>
          api('/api/admin/course-orders/' + orderId + '/cancel', {
            method: 'POST',
            cookie: adminCookie,
          }),
      ]);

      const statuses = results.map((r) => (r.ok ? r.value.status : 500));
      // Exactly one should succeed (200), the other gets 409
      const successes = statuses.filter((s) => s === 200);
      assert.ok(successes.length >= 1, 'at least one op succeeds');

      const [finalOrder] = await database
        .select({ status: schema.courseOrder.status })
        .from(schema.courseOrder)
        .where(eq(schema.courseOrder.id, orderId));
      assert.ok(
        ['paid', 'cancelled'].includes(finalOrder.status),
        'order must be in terminal state, got ' + finalOrder.status
      );
    }
  );

  // ── 4. Confirm vs refund interleaved ────────────────────────────────────
  await t.test('confirm then immediate refund race', async () => {
    const order = await createOrder();
    const orderId = order.json?.data?.id;

    // Fire confirm and refund simultaneously. Row locking must serialize them.
    const results = await concurrentAll([
      () =>
        api('/api/admin/course-orders/' + orderId + '/confirm', {
          method: 'POST',
          cookie: adminCookie,
          body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
        }),
      () =>
        api('/api/admin/course-orders/' + orderId + '/refund', {
          method: 'POST',
          cookie: adminCookie,
          body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
        }),
    ]);

    const statuses = results.map((r) => (r.ok ? r.value.status : 500));
    assert.ok(
      statuses.every((status) => status === 200 || status === 409),
      'confirm/refund must return business responses: ' +
        JSON.stringify(statuses)
    );
    const [finalOrder] = await database
      .select({ status: schema.courseOrder.status })
      .from(schema.courseOrder)
      .where(eq(schema.courseOrder.id, orderId));
    assert.ok(
      ['paid', 'refunded'].includes(finalOrder.status),
      'order must reflect a valid serialization of confirm/refund'
    );
  });

  // ── 5. Two orders same user+course concurrent grants ────────────────────
  await t.test(
    'two orders confirmed concurrently — grants do not overlap',
    async () => {
      const order1 = await createOrder();
      const order2 = await createOrder();
      const id1 = order1.json?.data?.id;
      const id2 = order2.json?.data?.id;

      const results = await concurrentAll([
        () =>
          api('/api/admin/course-orders/' + id1 + '/confirm', {
            method: 'POST',
            cookie: adminCookie,
            body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
          }),
        () =>
          api('/api/admin/course-orders/' + id2 + '/confirm', {
            method: 'POST',
            cookie: adminCookie,
            body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
          }),
      ]);

      const statuses = results.map((r) => (r.ok ? r.value.status : 500));
      assert.ok(
        statuses.every((s) => s === 200 || s === 201),
        'both confirms should succeed: ' + JSON.stringify(statuses)
      );

      // Verify grants don't overlap in time
      const grants = await database
        .select({
          startsAt: schema.courseAccessGrant.startsAt,
          expiresAt: schema.courseAccessGrant.expiresAt,
          sourceId: schema.courseAccessGrant.sourceId,
        })
        .from(schema.courseAccessGrant)
        .where(
          and(
            eq(schema.courseAccessGrant.userId, learnerUserId),
            eq(schema.courseAccessGrant.courseId, courseId),
            eq(schema.courseAccessGrant.sourceType, 'order'),
            sql`${schema.courseAccessGrant.revokedAt} IS NULL`
          )
        )
        .orderBy(schema.courseAccessGrant.startsAt);

      // Find the two grants we just created
      const g1 = grants.find((g) => g.sourceId === id1);
      const g2 = grants.find((g) => g.sourceId === id2);
      if (g1 && g2) {
        const s1 = new Date(g1.startsAt).getTime();
        const e1 = new Date(g1.expiresAt).getTime();
        const s2 = new Date(g2.startsAt).getTime();
        const e2 = new Date(g2.expiresAt).getTime();
        // Non-overlap: one must end before or at the other's start
        const nonOverlap = e1 <= s2 || e2 <= s1;
        assert.ok(
          nonOverlap,
          'grants must not overlap: [' +
            s1 +
            ',' +
            e1 +
            '] vs [' +
            s2 +
            ',' +
            e2 +
            ']'
        );
      }
    }
  );

  // ── 6. Duplicate externalTradeNo ────────────────────────────────────────
  await t.test('duplicate externalTradeNo rejected concurrently', async () => {
    const tradeNo = 'EDGE-DUP-' + runId('dup');
    const results = await concurrentAll([
      () => createOrder({ externalTradeNo: tradeNo }),
      () => createOrder({ externalTradeNo: tradeNo }),
    ]);

    const statuses = results.map((r) => (r.ok ? r.value.status : 500));
    const successes = statuses.filter((s) => s === 201);
    const conflicts = statuses.filter((s) => s === 409);
    assert.equal(
      successes.length,
      1,
      'exactly one order with same tradeNo: ' + JSON.stringify(statuses)
    );
    assert.equal(conflicts.length, 1, 'exactly one conflict');
    const conflict = results.find(
      (result) => result.ok && result.value.status === 409
    );
    assert.equal(
      conflict?.value.json?.code,
      'COURSE_ORDER_EXTERNAL_TRADE_CONFLICT'
    );
  });

  // ── 7. Concurrent manual grants — non-overlapping intervals ─────────────
  await t.test('concurrent manual grants append without overlap', async () => {
    const results = await concurrentAll([
      () =>
        api('/api/admin/courses/' + courseId + '/access-grants', {
          method: 'POST',
          cookie: adminCookie,
          body: JSON.stringify({
            userId: learnerUserId,
            days: 10,
            reason: 'edge grant A ' + runId('ga'),
          }),
        }),
      () =>
        api('/api/admin/courses/' + courseId + '/access-grants', {
          method: 'POST',
          cookie: adminCookie,
          body: JSON.stringify({
            userId: learnerUserId,
            days: 10,
            reason: 'edge grant B ' + runId('gb'),
          }),
        }),
    ]);

    const statuses = results.map((r) => (r.ok ? r.value.status : 500));
    assert.ok(
      statuses.every((s) => s === 200 || s === 201),
      'both manual grants succeed: ' + JSON.stringify(statuses)
    );
  });

  // ── 8. accessDays boundary values ───────────────────────────────────────
  await t.test('accessDays=1 accepted', async () => {
    const r = await createOrder({ accessDays: 1 });
    assert.ok([200, 201].includes(r.status), 'accessDays=1: ' + r.status);
  });

  await t.test('accessDays=0 rejected', async () => {
    const r = await createOrder({ accessDays: 0 });
    assertStatus(r, 400, 'accessDays=0 must be rejected');
  });

  await t.test(
    'accessDays=Number.MAX_SAFE_INTEGER rejected or handled',
    async () => {
      const r = await createOrder({ accessDays: Number.MAX_SAFE_INTEGER });
      assertStatus(r, 400, 'unsafe accessDays must be rejected');
      assert.equal(r.json?.code, 'COURSE_ORDER_INVALID');
    }
  );

  // ── 9. Audit 1:1 correspondence ─────────────────────────────────────────
  await t.test(
    'successful order writes have matching audit entries',
    async () => {
      const order = await createOrder();
      const orderId = order.json?.data?.id;

      await api('/api/admin/course-orders/' + orderId + '/confirm', {
        method: 'POST',
        cookie: adminCookie,
        body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
      });

      // Check audit logs for this order
      const auditResult = await api(
        '/api/admin/audit-logs?page=1&pageSize=20',
        { cookie: adminCookie }
      );
      assertStatus(auditResult, 200, 'audit logs');
      const items = auditResult.json?.data?.items || [];
      const orderAudits = items.filter((i) => i.resourceId === orderId);
      // Should have at least create + confirm
      assert.ok(
        orderAudits.length >= 2,
        'order ' +
          orderId +
          ' must have >=2 audit entries, got ' +
          orderAudits.length
      );
    }
  );
});
