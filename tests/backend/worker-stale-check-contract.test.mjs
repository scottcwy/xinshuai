/**
 * 生产加固批次 B（B6）：Worker 心跳 stale 检测契约测试。
 * 纯依赖注入行为测试（不访问真实 DB/邮件）。
 * 覆盖：旧心跳 → stale + 告警 + 邮件；新心跳 → ok + resolve open 告警；
 * 已存在同类型 open 告警时跳过邮件（重复运行不重复发邮件）。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const WORKER = 'src/workers/worker-stale-check.ts';

const { runWorkerStaleCheck } =
  await import('../../src/workers/worker-stale-check.ts');

const NOW = new Date('2026-01-01T00:00:00.000Z');
const STALE_MS = 90 * 1000;

test('旧心跳 → stale + 写告警 + 发邮件', async () => {
  let alertCreated = false;
  let emailSent = false;
  const result = await runWorkerStaleCheck({
    now: NOW,
    readHeartbeat: async () => ({
      lastSeenAt: new Date(NOW.getTime() - STALE_MS - 1000),
    }),
    hasOpenAlert: async () => false,
    createAlert: async () => {
      alertCreated = true;
    },
    resolveOpenAlerts: async () => 0,
    sendEmail: async () => {
      emailSent = true;
      return true;
    },
  });
  assert.equal(result.stale, true);
  assert.equal(result.reason, 'HEARTBEAT_STALE');
  assert.equal(alertCreated, true);
  assert.equal(emailSent, true);
  assert.equal(result.resolvedAlerts, 0);
});

test('新心跳 → ok 并 resolve 同类型 open 告警，不发邮件', async () => {
  let emailSent = false;
  const result = await runWorkerStaleCheck({
    now: NOW,
    readHeartbeat: async () => ({
      lastSeenAt: new Date(NOW.getTime() - 1000),
    }),
    hasOpenAlert: async () => false,
    createAlert: async () => {},
    resolveOpenAlerts: async () => 2,
    sendEmail: async () => {
      emailSent = true;
      return true;
    },
  });
  assert.equal(result.stale, false);
  assert.equal(result.reason, null);
  assert.equal(result.resolvedAlerts, 2);
  assert.equal(emailSent, false);
});

test('重复运行：已存在同类型 open 告警时跳过邮件且不重复建告警', async () => {
  let alertCreated = false;
  let emailSent = false;
  const result = await runWorkerStaleCheck({
    now: NOW,
    readHeartbeat: async () => ({
      lastSeenAt: new Date(NOW.getTime() - 2 * STALE_MS),
    }),
    hasOpenAlert: async () => true,
    createAlert: async () => {
      alertCreated = true;
    },
    resolveOpenAlerts: async () => 0,
    sendEmail: async () => {
      emailSent = true;
      return true;
    },
  });
  assert.equal(result.stale, true);
  assert.equal(alertCreated, false);
  assert.equal(emailSent, false);
});

test('无心跳记录 → stale（HEARTBEAT_MISSING）', async () => {
  const result = await runWorkerStaleCheck({
    now: NOW,
    readHeartbeat: async () => null,
    hasOpenAlert: async () => false,
    createAlert: async () => {},
    resolveOpenAlerts: async () => 0,
    sendEmail: async () => false,
  });
  assert.equal(result.stale, true);
  assert.equal(result.reason, 'HEARTBEAT_MISSING');
});

test('实现细节：阈值/告警类型/退出码/邮件 Provider 复用', async () => {
  const source = await read(WORKER);
  assert.match(source, /MEDIA_WORKER_HEARTBEAT_STALE_MS/);
  assert.match(source, /ALERT_TYPE = 'worker_heartbeat'/);
  assert.match(source, /severity: 'critical'/);
  assert.match(source, /createEmailProvider/);
  assert.match(source, /process\.exitCode = 1/);
  assert.match(source, /hasOpenAlert/);
});
