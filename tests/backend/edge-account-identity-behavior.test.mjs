/**
 * Account & identity behavioral tests against a real PostgreSQL.
 *
 * Covers the two services that today only have static contract coverage:
 * - src/modules/user/profile-service.ts
 * - src/modules/user/email-change-service.ts
 *
 * Uses the same isolated-schema pattern as inquiry-concurrency:
 * create a throwaway schema, point db() at it via DB_SCHEMA, run the real
 * service functions, then drop the schema. Skips when DATABASE_URL is unset.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import {
  createTestClient,
  dropTestSchema,
  errorCode,
  runConcurrent,
  summarize,
} from './helpers/concurrency.mjs';

const TEST_SCHEMA = `edge_test_auth_${Date.now().toString(36)}`;
let client;
let schemaCreated = false;

process.env.DATABASE_PROVIDER = 'postgres';
process.env.DB_SCHEMA = TEST_SCHEMA;
process.env.DB_SINGLETON_ENABLED = 'true';
process.env.DB_MAX_CONNECTIONS = '10';
process.env.AUTH_SECRET = 'test-secret-account-identity';
process.env.VITE_APP_URL = 'http://localhost:3000';

const { db, closeDb } = await import('../../src/core/db/index.ts');
const { getProfile, updateProfile } =
  await import('../../src/modules/user/profile-service.ts');
const {
  completeEmailChangeFromToken,
  EMAIL_CHANGE_REQUEST_TYPE,
  EMAIL_CHANGE_TTL_SECONDS,
  EMAIL_CHANGE_MAX_ATTEMPTS,
  requestEmailChange,
} = await import('../../src/modules/user/email-change-service.ts');
const { createEmailVerificationToken } = await import('better-auth/api');
const { getUuid } = await import('../../src/lib/hash.ts');
const { sha256Hex } = await import('../../src/lib/hash.ts');

const DDL = `
CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL DEFAULT 'test',
  "email" text NOT NULL UNIQUE,
  "email_verified" boolean NOT NULL DEFAULT false,
  "is_active" boolean NOT NULL DEFAULT true,
  "image" text,
  "utm_source" text NOT NULL DEFAULT '',
  "ip" text NOT NULL DEFAULT '',
  "locale" text NOT NULL DEFAULT '',
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "verification" (
  "id" text PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expires_at" timestamp NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_verification_identifier" ON "verification" ("identifier");
CREATE TABLE IF NOT EXISTS "session" (
  "id" text PRIMARY KEY,
  "expires_at" timestamp NOT NULL,
  "token" text NOT NULL UNIQUE,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now(),
  "ip_address" text,
  "user_agent" text,
  "user_id" text NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_session_user_expires" ON "session" ("user_id", "expires_at");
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

const USERS = {
  a: {
    id: 'user-a-account-identity',
    email: 'alice@example.com',
    name: 'Alice',
  },
  b: { id: 'user-b-account-identity', email: 'bob@example.com', name: 'Bob' },
  c: {
    id: 'user-c-account-identity',
    email: 'carol@example.com',
    name: 'Carol',
  },
};

const AUDIT_ACTION_REQUESTED = 'email_change.requested';
const AUDIT_ACTION_COMPLETED = 'email_change.completed';

async function insertUser(u) {
  const d = db();
  await d.execute(
    `INSERT INTO "user" ("id", "name", "email", "email_verified", "is_active", "created_at", "updated_at")
     VALUES (${`'${u.id}'`}, ${`'${u.name}'`}, ${`'${u.email}'`}, true, true, now(), now())
     ON CONFLICT ("id") DO NOTHING`
  );
}

async function insertSession(userId, token) {
  const d = db();
  await d.execute(
    `INSERT INTO "session" ("id", "expires_at", "token", "user_id")
     VALUES (${`'${getUuid()}'`}, now() + interval '7 days', ${`'${token}'`}, ${`'${userId}'`})`
  );
}

async function countSessions(userId) {
  const d = db();
  const [row] = await d.execute(
    `SELECT count(*)::int AS count FROM "session" WHERE "user_id" = ${`'${userId}'`}`
  );
  return Number(row?.count || 0);
}

async function countAudit(action, actorId) {
  const d = db();
  const [row] = await d.execute(
    `SELECT count(*)::int AS count FROM "audit_log" WHERE "action" = ${`'${action}'`} AND "actor_id" = ${`'${actorId}'`}`
  );
  return Number(row?.count || 0);
}

async function insertVerification({ userId, token, expiresAt }) {
  const d = db();
  const identifier = `email-change:${userId}`;
  await d.execute(
    `INSERT INTO "verification" ("id", "identifier", "value", "expires_at")
     VALUES (${`'${getUuid()}'`}, ${`'${identifier}'`}, ${`'${token}'`}, ${`'${expiresAt.toISOString()}'`})`
  );
}

async function tokenFor(
  oldEmail,
  newEmail,
  expiresInSeconds = EMAIL_CHANGE_TTL_SECONDS
) {
  return createEmailVerificationToken(
    process.env.AUTH_SECRET,
    oldEmail,
    newEmail,
    expiresInSeconds,
    { requestType: EMAIL_CHANGE_REQUEST_TYPE }
  );
}

function emailChangeRequest(userId, newEmail) {
  return requestEmailChange({
    userId,
    newEmail,
    request: new Request('http://localhost:3000/api/me/email-change', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '1.2.3.4',
      },
    }),
  });
}

describe(
  'edge account & identity behavior',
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
      for (const u of Object.values(USERS)) await insertUser(u);
    });

    after(async () => {
      await closeDb();
      if (client && schemaCreated) await dropTestSchema(client, TEST_SCHEMA);
      if (client) await client.end();
    });

    it('profile-service: getProfile returns the frozen projection and rejects missing users', async () => {
      const profile = await getProfile(USERS.a.id);
      assert.equal(profile.id, USERS.a.id);
      assert.equal(profile.email, USERS.a.email);
      assert.equal(profile.emailVerified, true);
      assert.equal(profile.image, null);
      assert.ok(profile.createdAt instanceof Date);
      assert.ok(profile.updatedAt instanceof Date);
      // Frozen projection: no isActive / roles / permissions leak.
      assert.deepEqual(
        Object.keys(profile).sort(),
        [
          'createdAt',
          'email',
          'emailVerified',
          'id',
          'image',
          'name',
          'updatedAt',
        ].sort()
      );
      await assert.rejects(
        () => getProfile('missing-user-account-identity'),
        (err) => err.code === 'UNAUTHORIZED'
      );
    });

    it('profile-service: updateProfile validates names and writes audit only on change', async () => {
      const beforeCount = await countAudit('profile.update', USERS.a.id);
      const updated = await updateProfile(
        USERS.a.id,
        { name: 'Alice Renamed' },
        new Request('http://localhost:3000/api/me/profile', { method: 'PATCH' })
      );
      assert.equal(updated.name, 'Alice Renamed');
      assert.equal(
        await countAudit('profile.update', USERS.a.id),
        beforeCount + 1
      );

      // Idempotent no-op: same name -> no audit write, same value returned.
      const again = await updateProfile(
        USERS.a.id,
        { name: 'Alice Renamed' },
        new Request('http://localhost:3000/api/me/profile', { method: 'PATCH' })
      );
      assert.equal(again.name, 'Alice Renamed');
      assert.equal(
        await countAudit('profile.update', USERS.a.id),
        beforeCount + 1
      );

      // Invalid names are rejected before any write.
      for (const bad of ['', '   ', 'a'.repeat(101), 'na\tme', '<b>name</b>']) {
        await assert.rejects(
          () =>
            updateProfile(
              USERS.a.id,
              { name: bad },
              new Request('http://localhost:3000/api/me/profile', {
                method: 'PATCH',
              })
            ),
          (err) => err.code === 'PROFILE_NAME_INVALID',
          `expected PROFILE_NAME_INVALID for ${JSON.stringify(bad)}`
        );
      }
      assert.equal(
        await countAudit('profile.update', USERS.a.id),
        beforeCount + 1
      );

      await assert.rejects(
        () =>
          updateProfile(
            'missing-user-account-identity',
            { name: 'X' },
            new Request('http://localhost:3000/api/me/profile', {
              method: 'PATCH',
            })
          ),
        (err) => err.code === 'UNAUTHORIZED'
      );
    });

    it('email-change: request rejects invalid, same-email and unknown-user inputs', async () => {
      await assert.rejects(
        () => emailChangeRequest(USERS.a.id, 'not-an-email'),
        (err) => err.code === 'EMAIL_CHANGE_INVALID'
      );
      await assert.rejects(
        () => emailChangeRequest(USERS.a.id, USERS.a.email),
        (err) => err.code === 'EMAIL_CHANGE_INVALID'
      );
      await assert.rejects(
        () =>
          emailChangeRequest(
            'missing-user-account-identity',
            'new@example.com'
          ),
        (err) => err.code === 'UNAUTHORIZED'
      );
    });

    it('email-change: occupied target returns pending without creating a token (anti-enumeration)', async () => {
      const result = await emailChangeRequest(USERS.a.id, USERS.b.email);
      assert.deepEqual(result, { status: 'pending' });
      // No verification row is created for the occupied path.
      const d = db();
      const [row] = await d.execute(
        `SELECT count(*)::int AS count FROM "verification" WHERE "identifier" = ${`'email-change:${USERS.a.id}'`}`
      );
      assert.equal(Number(row?.count || 0), 0);
      assert.equal(await countAudit(AUDIT_ACTION_REQUESTED, USERS.a.id), 1);
    });

    it('email-change: delivery fail-closed removes the token and throws EMAIL_DELIVERY_UNAVAILABLE', async () => {
      await assert.rejects(
        () => emailChangeRequest(USERS.c.id, 'delivery-fail@example.com'),
        (err) => err.code === 'EMAIL_DELIVERY_UNAVAILABLE'
      );
      const d = db();
      const [row] = await d.execute(
        `SELECT count(*)::int AS count FROM "verification" WHERE "identifier" = ${`'email-change:${USERS.a.id}'`}`
      );
      assert.equal(
        Number(row?.count || 0),
        0,
        'failed delivery must not leave a token'
      );
    });

    it('email-change: rate limits enforce the 60s minimum interval and the 5-attempt window', async () => {
      // The previous test already wrote one delivery_failed audit for user A;
      // an immediate follow-up must hit the minimum-interval guard.
      await assert.rejects(
        () => emailChangeRequest(USERS.a.id, 'rate-limit-min@example.com'),
        (err) => err.code === 'EMAIL_CHANGE_RATE_LIMITED'
      );

      // Seed EMAIL_CHANGE_MAX_ATTEMPTS audit rows spaced >60s apart inside the
      // window, then a fresh request must be rejected by the attempt cap.
      const d = db();
      const base = Date.now();
      for (let i = 0; i < EMAIL_CHANGE_MAX_ATTEMPTS; i++) {
        const at = new Date(base - (70 + i * 65) * 1000);
        await d.execute(
          `INSERT INTO "audit_log" ("id", "actor_id", "action", "resource_type", "resource_id", "after_json", "created_at")
         VALUES (${`'${getUuid()}'`}, ${`'${USERS.b.id}'`}, '${AUDIT_ACTION_REQUESTED}', 'user', ${`'${USERS.b.id}'`}, '{}', ${`'${at.toISOString()}'`})`
        );
      }
      await assert.rejects(
        () => emailChangeRequest(USERS.b.id, 'rate-limit-max@example.com'),
        (err) => err.code === 'EMAIL_CHANGE_RATE_LIMITED'
      );
    });

    it('email-change: complete succeeds atomically - email swapped, sessions deleted, audit written', async () => {
      const token = await tokenFor(USERS.b.email, 'bob-new@example.com');
      await insertVerification({
        userId: USERS.b.id,
        token,
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });
      await insertSession(USERS.b.id, 'session-bob-before-change');
      await insertSession(USERS.b.id, 'session-bob-before-change-2');
      assert.equal(await countSessions(USERS.b.id), 2);

      const result = await completeEmailChangeFromToken(token);
      assert.deepEqual(result, { status: 'completed' });

      const d = db();
      const [row] = await d.execute(
        `SELECT "email", "email_verified" FROM "user" WHERE "id" = ${`'${USERS.b.id}'`}`
      );
      assert.equal(row.email, 'bob-new@example.com');
      assert.equal(row.email_verified, true);
      assert.equal(
        await countSessions(USERS.b.id),
        0,
        'all sessions must be revoked'
      );
      assert.equal(await countAudit(AUDIT_ACTION_COMPLETED, USERS.b.id), 1);
      const [verification] = await d.execute(
        `SELECT count(*)::int AS count FROM "verification" WHERE "identifier" = ${`'email-change:${USERS.b.id}'`}`
      );
      assert.equal(
        Number(verification?.count || 0),
        0,
        'token must be single-use'
      );
    });

    it('email-change: expired token is rejected and consumed', async () => {
      const token = await tokenFor(
        USERS.c.email,
        'carol-expired@example.com',
        1
      );
      await insertVerification({
        userId: USERS.c.id,
        token,
        expiresAt: new Date(Date.now() - 1000),
      });
      await assert.rejects(
        () => completeEmailChangeFromToken(token),
        (err) => err.code === 'EMAIL_CHANGE_LINK_INVALID'
      );
      const d = db();
      const [row] = await d.execute(
        `SELECT count(*)::int AS count FROM "verification" WHERE "identifier" = ${`'email-change:${USERS.c.id}'`}`
      );
      assert.equal(
        Number(row?.count || 0),
        0,
        'expired token must be cleaned up'
      );
    });

    it('email-change: token reuse after success is rejected', async () => {
      const token = await tokenFor(USERS.c.email, 'carol-new@example.com');
      await insertVerification({
        userId: USERS.c.id,
        token,
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });
      await completeEmailChangeFromToken(token);
      await assert.rejects(
        () => completeEmailChangeFromToken(token),
        (err) => err.code === 'EMAIL_CHANGE_LINK_INVALID'
      );
    });

    it('email-change: occupied new email invalidates the token', async () => {
      // Alice still owns alice@example.com; Bob trying to take it must fail.
      const token = await tokenFor(USERS.b.email, USERS.a.email);
      await insertVerification({
        userId: USERS.b.id,
        token,
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });
      await assert.rejects(
        () => completeEmailChangeFromToken(token),
        (err) => err.code === 'EMAIL_CHANGE_LINK_INVALID'
      );
      const d = db();
      const [row] = await d.execute(
        `SELECT "email" FROM "user" WHERE "id" = ${`'${USERS.b.id}'`}`
      );
      assert.equal(
        row.email,
        'bob-new@example.com',
        'email must stay unchanged'
      );
    });

    it('email-change: concurrent double-complete lets exactly one win', async () => {
      const token = await tokenFor(USERS.a.email, 'alice-race@example.com');
      await insertVerification({
        userId: USERS.a.id,
        token,
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });
      const results = await runConcurrent(2, () =>
        completeEmailChangeFromToken(token)
      );
      const { fulfilled, rejected } = summarize(results);
      assert.equal(fulfilled.length, 1, 'exactly one concurrent complete wins');
      assert.equal(rejected.length, 1);
      assert.equal(errorCode(rejected[0]), 'EMAIL_CHANGE_LINK_INVALID');
      const d = db();
      const [row] = await d.execute(
        `SELECT "email" FROM "user" WHERE "id" = ${`'${USERS.a.id}'`}`
      );
      assert.equal(row.email, 'alice-race@example.com');
      assert.equal(await countAudit(AUDIT_ACTION_COMPLETED, USERS.a.id), 1);
    });

    it('email-change: old email is freed for takeover after the change completes', async () => {
      // Alice moved to alice-race@example.com above, so alice@example.com is free;
      // Carol is currently carol-new@example.com after the reuse test.
      const token = await tokenFor(
        'carol-new@example.com',
        'alice@example.com'
      );
      await insertVerification({
        userId: USERS.c.id,
        token,
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });
      const result = await completeEmailChangeFromToken(token);
      assert.deepEqual(result, { status: 'completed' });
      const d = db();
      const [row] = await d.execute(
        `SELECT "email" FROM "user" WHERE "id" = ${`'${USERS.c.id}'`}`
      );
      assert.equal(row.email, 'alice@example.com');
    });
  }
);
