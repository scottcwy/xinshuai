/**
 * 生产加固批次 B（B4）：认证审计契约测试（静态源码断言，防回归）。
 * 覆盖：事件词表、outcome/emailHash 字段、SHA-256 非明文邮箱、
 * 禁止密码/token/完整邮箱入库、审计失败不阻断认证。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const ROUTE = 'src/routes/api/auth/$.ts';
const AUDIT_SERVICE = 'src/modules/audit/service.ts';

test('audit service 提供非事务 writeAuditLog helper 且保留事务版', async () => {
  const service = await read(AUDIT_SERVICE);
  assert.match(service, /export async function writeAuditLog\(/);
  assert.match(service, /export async function writeAuditLogInTransaction\(/);
  assert.match(service, /await db\(\)\.insert\(auditLog\)/);
});

test('认证审计事件词表齐全', async () => {
  const route = await read(ROUTE);
  for (const action of [
    'auth.login',
    'auth.register',
    'auth.logout',
    'auth.password_reset_request',
    'auth.email_verified',
    'auth.rate_limited',
  ]) {
    assert.match(
      route,
      new RegExp(action.replace('.', '\\.')),
      `缺少事件 ${action}`
    );
  }
});

test('审计字段：outcome + emailHash（SHA-256，非明文）', async () => {
  const route = await read(ROUTE);
  assert.match(route, /sha256Hex\(email\.toLowerCase\(\)\)/);
  assert.match(
    route,
    /after:\s*\{\s*outcome: input\.outcome,\s*emailHash: input\.emailHash,\s*\}/
  );
  // 禁止把完整邮箱写进审计：after 只含 outcome/emailHash，且路由不保存明文 email。
  assert.doesNotMatch(route, /after:\s*\{[^}]*email:\s/);
});

test('审计 payload 不含密码/token/Session/Cookie', async () => {
  const route = await read(ROUTE);
  // 动作名 reset-password/password_reset_request 合法；密码值本身禁止入库。
  assert.doesNotMatch(route, /currentPassword/i);
  assert.doesNotMatch(route, /body\.password/i);
  assert.doesNotMatch(route, /password:\s/i);
  assert.doesNotMatch(route, /\btoken\b/i);
  assert.doesNotMatch(route, /cookie/i);
  // Session 仅用于 logout 的 actorId 解析，不得进入审计写入。
  assert.doesNotMatch(route, /writeAuditLog\([^)]*session/i);
});

test('审计写入失败必须 catch，不阻断认证主流程', async () => {
  const route = await read(ROUTE);
  assert.match(route, /try \{/);
  assert.match(route, /await writeAuditLog\(/);
  assert.match(route, /catch \(error\)/);
  assert.match(route, /AUTH_AUDIT_WRITE_FAILED/);
  assert.match(route, /console\.error/);
});

test('已登录操作尽力解析 actorId（logout），登录前为 null', async () => {
  const route = await read(ROUTE);
  assert.match(route, /auth\.api\.getSession/);
  assert.match(route, /session\?\.user\?\.id \|\| null/);
  assert.match(route, /actorId: input\.actorId \?\? null/);
});
