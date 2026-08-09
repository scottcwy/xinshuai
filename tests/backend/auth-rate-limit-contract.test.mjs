/**
 * 生产加固批次 B（B3）：认证限流包装层契约测试（静态源码断言，防回归）。
 * 覆盖：四个敏感端点接入 DB 限流、默认值（4.1）、request.clone()、
 * 超限 429 且不进 better-auth、不启用 better-auth 内置 rateLimit。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const ROUTE = 'src/routes/api/auth/$.ts';
const AUTH_CORE = 'src/core/auth/index.ts';
const RATE_LIMIT_DB = 'src/lib/rate-limit-db.ts';

test('auth route wraps better-auth handler and imports DB rate limit + email hash', async () => {
  const route = await read(ROUTE);
  assert.match(route, /createFileRoute\('\/api\/auth\/\$'\)/);
  assert.match(route, /auth\.handler\(request\)/);
  assert.match(route, /enforceDbRateLimit/);
  assert.match(route, /sha256Hex/);
  assert.match(route, /request\.clone\(\)/);
});

test('四个敏感端点接入限流，默认值符合 4.1', async () => {
  const route = await read(ROUTE);
  assert.match(route, /AUTH_RATE_LIMIT_WINDOW_MS = 10 \* 60 \* 1000/);
  assert.match(
    route,
    /'sign-in\/email': \{ limit: 5, includeEmailHash: true \}/
  );
  assert.match(
    route,
    /'sign-up\/email': \{ limit: 10, includeEmailHash: false \}/
  );
  assert.match(
    route,
    /'reset-password\/request': \{ limit: 5, includeEmailHash: true \}/
  );
  assert.match(
    route,
    /'verify-email': \{ limit: 10, includeEmailHash: false \}/
  );
});

test('限流 key 按 4.1 维度：登录/密码重置含 emailHash，注册/验证邮件按 ip', async () => {
  const route = await read(ROUTE);
  assert.match(
    route,
    /`auth:\$\{action\}:\$\{ip \|\| 'unknown'\}:\$\{emailHash \|\| ''\}`/
  );
  assert.match(route, /`auth:\$\{action\}:\$\{ip \|\| 'unknown'\}`/);
});

test('超限返回 429 + 稳定错误码，且不进入 better-auth', async () => {
  const route = await read(ROUTE);
  assert.match(route, /status: 429/);
  assert.match(route, /error: 'RATE_LIMITED'/);
  assert.match(route, /'retry-after'/);
  // 拒绝分支在调用 auth.handler 之前返回。
  const deniedIndex = route.indexOf('if (!allowed)');
  const handlerIndex = route.indexOf('auth.handler(request)');
  assert.ok(
    deniedIndex >= 0 && handlerIndex >= 0,
    '限流拒绝与 handler 调用均应存在'
  );
  assert.ok(deniedIndex < handlerIndex, '限流拒绝必须先于 handler 调用');
});

test('不启用 better-auth 内置 rateLimit', async () => {
  const authCore = await read(AUTH_CORE);
  assert.doesNotMatch(authCore, /rateLimit\s*:/);
  const route = await read(ROUTE);
  assert.doesNotMatch(route, /rateLimit\s*:/);
});

test('rate-limit-db helper 存在且为数据库 fail-open 语义', async () => {
  const helper = await read(RATE_LIMIT_DB);
  assert.match(helper, /export async function enforceDbRateLimit/);
  assert.match(helper, /pg_advisory_xact_lock\(hashtext/);
  assert.match(helper, /return true/);
  assert.match(helper, /catch \{/);
  assert.match(helper, /export async function resetDbRateLimit/);
});

test('登录成功清空该 key 计数（防爆破针对失败尝试，正常重复登录不累积）', async () => {
  const route = await read(ROUTE);
  assert.match(route, /resetDbRateLimit/);
  assert.match(
    route,
    /action === 'sign-in\/email' && rateLimitKey && response\.status < 400/
  );
});
