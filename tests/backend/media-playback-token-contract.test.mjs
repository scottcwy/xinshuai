import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createPlaybackTokenService,
  PLAYBACK_TOKEN_TTL_MS,
} from '../../src/modules/media/playback-token.ts';

// Deterministic secret for tests.
const SECRET = 'test-media-playback-secret-32bytes!';

// ── helpers ──────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeService(secret = SECRET) {
  return createPlaybackTokenService(secret);
}

// ── construction & safety ────────────────────────────────────────────────

test('createPlaybackTokenService rejects empty secret', () => {
  assert.throws(
    () => createPlaybackTokenService(''),
    (err) => err.code === 'PLAYBACK_TOKEN_SECRET_REQUIRED',
  );
  assert.throws(
    () => createPlaybackTokenService('   '),
    (err) => err.code === 'PLAYBACK_TOKEN_SECRET_REQUIRED',
  );
});

test('createPlaybackTokenService accepts any non-empty secret', () => {
  assert.doesNotThrow(() => createPlaybackTokenService('x'));
  assert.doesNotThrow(() => createPlaybackTokenService(SECRET));
});

test('service exposes only sign and verify — no internal state leaks', () => {
  const svc = makeService();
  assert.equal(typeof svc.signMePlaybackToken, 'function');
  assert.equal(typeof svc.signAdminPlaybackToken, 'function');
  assert.equal(typeof svc.signPublicPlaybackToken, 'function');
  assert.equal(typeof svc.verifyPlaybackToken, 'function');
  const keys = Object.keys(svc);
  assert.deepEqual(keys, [
    'signMePlaybackToken',
    'signAdminPlaybackToken',
    'signPublicPlaybackToken',
    'verifyPlaybackToken',
  ]);
});

// ── scope: me (userId + lessonId + assetId) ──────────────────────────────

test('signMePlaybackToken produces verifiable token with correct scope', () => {
  const svc = makeService();
  const token = svc.signMePlaybackToken({
    userId: 'u-1',
    lessonId: 'l-42',
    assetId: 'a-99',
  });

  assert.equal(typeof token, 'string');
  assert.ok(token.length > 0, 'token is non-empty');

  const result = svc.verifyPlaybackToken(token);
  assert.equal(result.scope, 'me');
  assert.equal(result.userId, 'u-1');
  assert.equal(result.lessonId, 'l-42');
  assert.equal(result.assetId, 'a-99');
  assert.ok(
    typeof result.expiresAt === 'number',
    'expiresAt must be a number (epoch ms)',
  );
  assert.ok(
    result.expiresAt > Date.now(),
    'expiresAt must be in the future',
  );
});

test('signMePlaybackToken rejects missing fields', () => {
  const svc = makeService();
  assert.throws(
    () => svc.signMePlaybackToken({ userId: '', lessonId: 'l', assetId: 'a' }),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
  assert.throws(
    () => svc.signMePlaybackToken({ userId: 'u', lessonId: '', assetId: 'a' }),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
  assert.throws(
    () => svc.signMePlaybackToken({ userId: 'u', lessonId: 'l', assetId: '' }),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
});

test('signMePlaybackToken rejects scope fields containing colon separator', () => {
  const svc = makeService();
  assert.throws(
    () =>
      svc.signMePlaybackToken({
        userId: 'u:evil',
        lessonId: 'l',
        assetId: 'a',
      }),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
  assert.throws(
    () =>
      svc.signMePlaybackToken({
        userId: 'u',
        lessonId: 'l:evil',
        assetId: 'a',
      }),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
});

// ── scope: admin (userId + assetId) ──────────────────────────────────────

test('signAdminPlaybackToken produces verifiable token with correct scope', () => {
  const svc = makeService();
  const token = svc.signAdminPlaybackToken({
    userId: 'admin-1',
    assetId: 'a-99',
  });

  const result = svc.verifyPlaybackToken(token);
  assert.equal(result.scope, 'admin');
  assert.equal(result.userId, 'admin-1');
  assert.equal(result.assetId, 'a-99');
  assert.ok(!('lessonId' in result));
  assert.ok(!('caseId' in result));
  assert.ok(result.expiresAt > Date.now());
});

test('signAdminPlaybackToken rejects missing fields', () => {
  const svc = makeService();
  assert.throws(
    () => svc.signAdminPlaybackToken({ userId: '', assetId: 'a' }),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
  assert.throws(
    () => svc.signAdminPlaybackToken({ userId: 'u', assetId: '' }),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
});

// ── scope: public (caseId + assetId) ─────────────────────────────────────

test('signPublicPlaybackToken produces verifiable token with correct scope', () => {
  const svc = makeService();
  const token = svc.signPublicPlaybackToken({
    caseId: 'portfolio-7',
    assetId: 'a-99',
  });

  const result = svc.verifyPlaybackToken(token);
  assert.equal(result.scope, 'public');
  assert.equal(result.caseId, 'portfolio-7');
  assert.equal(result.assetId, 'a-99');
  assert.ok(!('userId' in result));
  assert.ok(!('lessonId' in result));
  assert.ok(result.expiresAt > Date.now());
});

// ── expiry ───────────────────────────────────────────────────────────────

test('PLAYBACK_TOKEN_TTL_MS is exactly 10 minutes', () => {
  assert.equal(PLAYBACK_TOKEN_TTL_MS, 10 * 60 * 1000);
});

test('verifyPlaybackToken rejects expired tokens', async () => {
  // Use an overridden service with 1ms TTL plus a brief sleep.
  const svc = createPlaybackTokenService(SECRET, 1);
  const token = svc.signAdminPlaybackToken({
    userId: 'u',
    assetId: 'a',
  });
  await sleep(10); // ensure it expires
  assert.throws(
    () => svc.verifyPlaybackToken(token),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
});

test('verifyPlaybackToken accepts tokens within TTL', () => {
  const svc = makeService();
  const token = svc.signAdminPlaybackToken({
    userId: 'u',
    assetId: 'a',
  });
  const result = svc.verifyPlaybackToken(token);
  assert.equal(result.userId, 'u');
});

// ── signature integrity ──────────────────────────────────────────────────

test('verifyPlaybackToken rejects tampered tokens', () => {
  const svc = makeService();
  const token = svc.signMePlaybackToken({
    userId: 'u-1',
    lessonId: 'l-42',
    assetId: 'a-99',
  });

  // Flip one character in the payload part (before the signature separator)
  const parts = token.split('.');
  const tamperedPayload = parts[0].slice(0, -2) + 'XX';
  const tamperedToken = tamperedPayload + '.' + parts[1];

  assert.throws(
    () => svc.verifyPlaybackToken(tamperedToken),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
});

test('verifyPlaybackToken rejects token with wrong secret', () => {
  const svcA = createPlaybackTokenService('secret-a-32bytes-long-enough!!');
  const svcB = createPlaybackTokenService('secret-b-32bytes-long-enough!!');

  const token = svcA.signAdminPlaybackToken({
    userId: 'u',
    assetId: 'a',
  });

  assert.throws(
    () => svcB.verifyPlaybackToken(token),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
});

test('verifyPlaybackToken rejects garbage input', () => {
  const svc = makeService();
  const garbage = [
    '',
    'not-a-token',
    'no-dot',
    '.',
    'part1.',
    '.part2',
  ];
  for (const g of garbage) {
    assert.throws(
      () => svc.verifyPlaybackToken(g),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
    );
  }
});

test('verifyPlaybackToken rejects tokens with unknown scope', () => {
  const svc = makeService();
  const token = svc.signAdminPlaybackToken({
    userId: 'u',
    assetId: 'a',
  });
  // Tamper the scope byte
  const parts = token.split('.');
  const payload = Buffer.from(parts[0], 'base64url');
  payload[0] = 0xff; // invalid scope
  const tamperedToken =
    Buffer.from(payload).toString('base64url') + '.' + parts[1];
  assert.throws(
    () => svc.verifyPlaybackToken(tamperedToken),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
});

// ── no bearer auth ───────────────────────────────────────────────────────

test('verifyPlaybackToken does not accept Authorization: Bearer tokens', () => {
  const svc = makeService();
  const token = svc.signAdminPlaybackToken({
    userId: 'u',
    assetId: 'a',
  });
  // Pretend someone uses it as a Bearer token — it's unrelated to our
  // internal format, so even a valid token fails here by design.
  const bearerToken = `Bearer ${token}`;
  assert.throws(
    () => svc.verifyPlaybackToken(bearerToken),
    (err) => err.code === 'PLAYBACK_TOKEN_INVALID',
  );
});

// ── scope enforcement ────────────────────────────────────────────────────

test('verifyPlaybackToken returns full scope payload so routes can match fields', () => {
  const svc = makeService();
  const token = svc.signMePlaybackToken({
    userId: 'u-1',
    lessonId: 'l-42',
    assetId: 'a-99',
  });
  const result = svc.verifyPlaybackToken(token);

  // Route handler must be able to match userId from the cookie
  // against the token's userId.
  assert.equal(result.userId, 'u-1');
  assert.equal(result.lessonId, 'l-42');
  assert.equal(result.assetId, 'a-99');
  assert.equal(result.scope, 'me');
});

// ── cross-scope rejection ────────────────────────────────────────────────

test('me token cannot be used where admin scope is expected', () => {
  const svc = makeService();
  const token = svc.signMePlaybackToken({
    userId: 'u-1',
    lessonId: 'l-42',
    assetId: 'a-99',
  });
  const result = svc.verifyPlaybackToken(token);
  assert.notEqual(result.scope, 'admin');
  assert.notEqual(result.scope, 'public');
});

test('public token cannot be used where me scope is expected', () => {
  const svc = makeService();
  const token = svc.signPublicPlaybackToken({
    caseId: 'p-1',
    assetId: 'a-99',
  });
  const result = svc.verifyPlaybackToken(token);
  assert.equal(result.scope, 'public');
  assert.ok(!('userId' in result));
  assert.ok(!('lessonId' in result));
});

// ── determinism ──────────────────────────────────────────────────────────

test('same inputs produce same token (deterministic HMAC, no unnecessary nonce)', () => {
  const svc = createPlaybackTokenService(SECRET, 60_000 /* fixed TTL for test */);
  const fields = { userId: 'u', assetId: 'a' };
  const t1 = svc.signAdminPlaybackToken(fields);
  const t2 = svc.signAdminPlaybackToken(fields);
  // Tokens are deterministic: same secret + same fields at the same
  // timestamp-boundary produce the same HMAC. No random nonce is needed
  // because the signing request is always behind auth/Origin checks.
  assert.equal(t1, t2);
});
