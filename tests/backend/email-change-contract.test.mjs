/**
 * Frozen email-change contract. These tests intentionally start red until the
 * route, pending service, delivery boundary, and better-auth verification hook
 * are implemented together.
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const exists = async (path) => {
  try {
    await read(path);
    return true;
  } catch {
    return false;
  }
};

const ROUTE = 'src/routes/api/me/email-change.ts';
const SERVICE = 'src/modules/user/email-change-service.ts';
const AUTH = 'src/core/auth/index.ts';
const API = 'docs/backend/API.md';
const DATA_MODEL = 'docs/backend/DATA_MODEL.md';
const ROADMAP = 'docs/backend/ROADMAP.md';

test('email-change route exposes only the frozen POST request boundary', async () => {
  assert.equal(await exists(ROUTE), true);
  const route = await read(ROUTE);

  assert.match(route, /createFileRoute\('\/api\/me\/email-change'\)/);
  assert.match(route, /handlers:\s*\{[^}]*\bPOST\b/);
  assert.doesNotMatch(route, /handlers:\s*\{[^}]*\bGET\b/);
  assert.match(route, /requireActiveSessionUser/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(route, /verifyCurrentPassword/);
  assert.match(route, /newEmail/);
  assert.match(route, /currentPassword/);
  assert.match(route, /EMAIL_CHANGE_INVALID/);
});

test('email-change request uses PostgreSQL pending replacement and rate limits', async () => {
  assert.equal(await exists(SERVICE), true);
  const service = await read(SERVICE);

  assert.match(service, /transaction/);
  assert.match(service, /verification/);
  assert.match(service, /for\(['"]update['"]\)|FOR UPDATE/);
  assert.match(service, /EMAIL_CHANGE_RATE_LIMITED/);
  assert.match(service, /60/);
  assert.match(service, /5/);
  assert.match(service, /3600/);
  assert.match(service, /email-change/);
  assert.match(service, /delete\([^)]*verification/);
  assert.match(service, /email_change\.requested/);
});

test('email-change audit data masks email and never accepts password or token fields', async () => {
  const service = await read(SERVICE);

  assert.match(service, /maskEmail|maskedEmail/);
  assert.doesNotMatch(service, /currentPassword.*after|after.*currentPassword/);
  assert.doesNotMatch(service, /token.*after|after.*token/);
});

test('email-change delivery fails closed and removes pending token', async () => {
  const route = await read(ROUTE);
  const service = await read(SERVICE);
  const auth = await read(AUTH);
  const combined = `${route}\n${service}\n${auth}`;

  assert.match(combined, /EMAIL_DELIVERY_UNAVAILABLE/);
  assert.match(
    combined,
    /deletePending|deleteVerification|delete.*verification/
  );
  assert.match(combined, /sendEmail|sendVerificationEmail/);
  assert.match(combined, /status:\s*['"]pending['"]/);
  assert.match(combined, /202/);
});

test('native signed token and verify-email hook complete email change atomically', async () => {
  const auth = await read(AUTH);
  const service = await read(SERVICE);
  const combined = `${auth}\n${service}`;

  assert.match(combined, /createEmailVerificationToken/);
  assert.match(combined, /verifyJWT/);
  assert.match(combined, /requestType/);
  assert.match(combined, /\/verify-email/);
  assert.match(combined, /consume|delete.*verification/);
  assert.match(combined, /email_change\.completed/);
  assert.match(combined, /deleteUserSessions|authSession/);
  assert.match(combined, /transaction/);
  assert.match(combined, /EMAIL_CHANGE_LINK_INVALID/);
});

test('email-change keeps the old email as login identifier until verification', async () => {
  const service = await read(SERVICE);
  const auth = await read(AUTH);
  const combined = `${service}\n${auth}`;

  assert.match(combined, /updateTo/);
  assert.match(combined, /emailVerified/);
  assert.match(combined, /email-change/);
  assert.doesNotMatch(combined, /updateUserByEmail\([^)]*newEmail/);
});

test('email-change does not add an administrator email-reset route or a second token', async () => {
  const route = await read(ROUTE);
  const combined = `${route}\n${await read(AUTH)}`;

  assert.doesNotMatch(combined, /email-reset|emailReset/);
  assert.doesNotMatch(combined, /jwt\.sign|signJwt|jsonwebtoken/);
  assert.match(combined, /better-auth|betterAuth|createEmailVerificationToken/);
});

test('email-change implementation status is synchronized across the frozen spec', async () => {
  const [api, dataModel, roadmap] = await Promise.all([
    read(API),
    read(DATA_MODEL),
    read(ROADMAP),
  ]);

  assert.match(api, /当前邮箱变更切片状态：`FROZEN \/ IMPLEMENTED`/);
  assert.doesNotMatch(api, /邮箱变更补齐契约仍为 `REQUIRED \/ PLANNED`/);
  assert.match(
    dataModel,
    /邮箱变更、有效权限读取和完整用户管理补齐契约已为 `REQUIRED \/ VERIFIED`/
  );
  assert.match(roadmap, /邮箱变更、完整用户读取\/状态管理/);
  assert.doesNotMatch(roadmap, /邮箱变更仍为 `REQUIRED \/ PLANNED`/);
});
