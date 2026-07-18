import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

async function exists(path) {
  try {
    await access(new URL(path, root));
    return true;
  } catch {
    return false;
  }
}

test('course order schema is separate, non-cascading, and four-state', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    const start = schema.indexOf('export const courseOrder = table(');
    const end = schema.indexOf('export const', start + 1);
    assert.notEqual(start, -1, `${dialect} course_order must exist`);
    const block = schema.slice(start, end === -1 ? schema.length : end);
    assert.match(block, /orderNo: .*order_no/);
    assert.match(block, /userId: .*user_id/);
    assert.match(block, /courseId: .*course_id/);
    assert.match(block, /amountCents: .*amount_cents/);
    assert.match(block, /paymentMethod: .*payment_method/);
    assert.match(block, /externalTradeNo: .*external_trade_no/);
    assert.match(block, /accessDays: .*access_days/);
    assert.match(block, /createdBy: .*created_by/);
    assert.match(block, /confirmedBy: .*confirmed_by/);
    assert.match(block, /cancelledAt: .*cancelled_at/);
    assert.match(block, /refundedAt: .*refunded_at/);
    assert.match(block, /uq_course_order_external_trade/);
    assert.doesNotMatch(block, /onDelete: ['"]cascade['"]/s);
  }
});

test('course order service uses its own transaction and order-backed grant source', async () => {
  const serviceExists = await exists('src/modules/course-orders/service.ts');
  assert.equal(serviceExists, true, 'course order service must exist');
  if (!serviceExists) return;

  const service = await read('src/modules/course-orders/service.ts');
  assert.match(service, /db\(\)\.transaction/);
  assert.match(service, /courseOrder/);
  assert.match(
    service,
    /courseAccessGrant|createCourseAccessGrantInTransaction/
  );
  assert.match(service, /pending/);
  assert.match(service, /paid/);
  assert.match(service, /cancelled/);
  assert.match(service, /refunded/);
  assert.match(service, /course_access_grant|sourceType.*order/);
  assert.match(service, /ACCESS_GRANT|grant/);
  assert.doesNotMatch(service, /(^|\n)\s*order\s*,/);
  assert.doesNotMatch(service, /order\.(status|amount|productId)/);
});

test('course order routes enforce admin, origin, password, and stable responses', async () => {
  const routes = [
    'src/routes/api/admin/course-orders.ts',
    'src/routes/api/admin/course-orders/$orderId/confirm.ts',
    'src/routes/api/admin/course-orders/$orderId/cancel.ts',
    'src/routes/api/admin/course-orders/$orderId/refund.ts',
  ];
  for (const path of routes) {
    assert.equal(await exists(path), true, `${path} must exist`);
    const route = await read(path);
    assert.match(route, /requireAdminPermission/);
    assert.match(route, /respData|respPage/);
  }

  for (const path of [
    'src/routes/api/admin/course-orders/$orderId/confirm.ts',
    'src/routes/api/admin/course-orders/$orderId/refund.ts',
  ]) {
    const route = await read(path);
    assert.match(route, /verifyCurrentPassword/);
    assert.match(route, /requireSafeMutationOrigin/);
  }
});

test('course order contract documents idempotent status transitions and migration', async () => {
  const api = await read('docs/backend/API.md');
  assert.match(api, /course_order|course-orders/);
  assert.match(api, /pending.*paid.*refunded/s);
  assert.match(api, /重复.*确认|幂等/s);
  assert.match(api, /amountCents|amount_cents/);

  const response = await read('src/lib/resp.ts');
  assert.match(response, /COURSE_ORDER_INVALID: 400/);
  assert.match(response, /COURSE_ORDER_STATE_CONFLICT: 409/);

  const entries = await readdir(new URL('../../drizzle/', import.meta.url));
  const migration = (
    await Promise.all(
      entries
        .filter((entry) => entry.endsWith('.sql'))
        .map((entry) => read(`drizzle/${entry}`))
    )
  ).join('\n');
  assert.match(migration, /CREATE TABLE "course_order"/);
  assert.match(migration, /uq_course_order_external_trade/);
});
