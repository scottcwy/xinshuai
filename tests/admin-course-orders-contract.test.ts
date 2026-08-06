import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path = 'src/routes/admin/course-orders.tsx') =>
  readFile(new URL(path, root), 'utf8');

test('course orders use the frozen list endpoint and filter allowlist', async () => {
  const source = await read();

  assert.match(source, /\/api\/admin\/course-orders\?\$\{params\}/);
  assert.match(source, /queryKey: \['admin-course-orders', page, filters\]/);
  assert.match(source, /status: '' \| OrderStatus/);
  assert.match(source, /userId: string/);
  assert.match(source, /courseId: string/);
  assert.match(source, /Object\.entries\(filters\)/);
  assert.match(source, /pageSize: String\(pageSize\)/);
});

test('course order creation sends the frozen body and keeps pending semantics', async () => {
  const source = await read();

  assert.match(
    source,
    /apiPost<CourseOrder>\('\/api\/admin\/course-orders', value\)/
  );
  for (const field of [
    'userId: value.userId.trim()',
    'courseId: value.courseId',
    'amountCents: Number(value.amountCents)',
    'paymentMethod: value.paymentMethod.trim()',
    'externalTradeNo: value.externalTradeNo.trim() || undefined',
    'accessDays: Number(value.accessDays)',
  ]) {
    assert.ok(source.includes(field), `missing frozen field mapping: ${field}`);
  }
  assert.match(source, /当前状态为待确认收款/);
  assert.match(source, /createForm\.reset\(\)/);
});

test('course order actions use confirm, cancel, and refund endpoints', async () => {
  const source = await read();

  assert.match(
    source,
    /const base = `\/api\/admin\/course-orders\/\$\{encodeURIComponent\(input\.orderId\)\}`/
  );
  assert.match(source, /\$\{base\}\/confirm/);
  assert.match(source, /\$\{base\}\/cancel/);
  assert.match(source, /\$\{base\}\/refund/);
  assert.match(source, /currentPassword: input\.currentPassword/);
  assert.match(source, /reason: input\.reason\?\.trim\(\) \|\| undefined/);
});

test('course orders expose all frozen states and order qualification linkage', async () => {
  const source = await read();

  for (const status of ['pending', 'paid', 'cancelled', 'refunded']) {
    assert.match(source, new RegExp(status));
  }
  assert.match(source, /课程已开通/);
  assert.match(source, /课程访问已关闭/);
  assert.match(source, /确认收款后开通课程/);
  assert.doesNotMatch(source, /由订单 \$\{order\.orderNo\} 开通/);
  assert.doesNotMatch(source, /订单 \$\{order\.orderNo\} 已退款/);
});

test('course order display translates internal values into Chinese user copy', async () => {
  const source = await read();

  assert.match(source, /const ALL_STATUS_VALUE = '全部状态'/);
  assert.doesNotMatch(source, /value="all"|value === 'all'|\|\| 'all'/);
  assert.match(source, /offline: '线下收款'/);
  assert.match(source, /已登记付款凭证/);
  assert.match(source, /未登记付款凭证/);
  assert.match(source, /function orderReferenceLabel/);
  assert.doesNotMatch(source, /\{order\.orderNo\}|\{order\.externalTradeNo\}/);
  assert.doesNotMatch(source, /\{activeAction\.order\.orderNo\}/);
});

test('course order list and confirmations hide internal user and course identifiers', async () => {
  const source = await read();

  assert.match(
    source,
    /interface OrderFilters \{\s*status: '' \| OrderStatus;\s*\}/s
  );
  assert.doesNotMatch(source, /用户 ID|课程 ID|按用户 ID筛选|按课程 ID筛选/);
  assert.doesNotMatch(
    source,
    /用户：\{order\.userId\}|课程：\{order\.courseId\}/
  );
  assert.doesNotMatch(
    source,
    /\{activeAction\.order\.userId\}|\{activeAction\.order\.courseId\}/
  );
});

test('course order failures retain form state and conflicts can reload queries', async () => {
  const source = await read();

  assert.match(source, /MutationFeedback/);
  assert.match(source, /AdminConflictState/);
  assert.match(source, /onReload=\{onReload\}/);
  assert.match(source, /if \(createMutation\.variables\)/);
  assert.match(source, /if \(actionMutation\.variables\)/);
  assert.match(source, /void listQuery\.refetch\(\)/);
  assert.match(source, /disabled=\{createMutation\.isPending\}/);
  assert.match(source, /disabled=\{actionMutation\.isPending\}/);
});

test('course order mutations invalidate orders and qualification queries', async () => {
  const source = await read();

  assert.match(
    source,
    /invalidateQueries\(\{ queryKey: \['admin-course-orders'\] \}\)/
  );
  assert.match(source, /queryKey: \['admin-course-access-grants'\]/);
});

test('course order creation offers existing user and restricted course candidates', async () => {
  const source = await read();
  const picker = await read('src/routes/admin/-admin-entity-pickers.tsx');

  assert.match(source, /AdminUserSearchPicker/);
  assert.match(source, /AdminCoursePicker/);
  assert.match(picker, /users\.read/);
  assert.match(picker, /courses\.read/);
  assert.match(picker, /搜索用户/);
  assert.match(picker, /搜索课程/);
  assert.doesNotMatch(picker, /搜索已有记录/);
  assert.doesNotMatch(picker, /用户 ID|课程 ID|手动输入|保留手动输入/);
});

test('course order picker IDs do not collide with the filter controls', async () => {
  const source = await read();

  assert.match(source, /id="course-order-create-user"/);
  assert.match(source, /id="course-order-create-course"/);
  assert.doesNotMatch(
    source,
    /<AdminUserSearchPicker[\s\S]*?id="course-order-user"/
  );
});
