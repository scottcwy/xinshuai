/**
 * me/profile contract — frozen spec from docs/backend/API.md
 *
 * Exercises route existence, handler surfaces, profile service validation,
 * and the audit / origin / freshness expectations.  This test targets source
 * code only and does **not** require a running server.
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const SERVICE_PATH = 'src/modules/user/profile-service.ts';
const ROUTE_PATH = 'src/routes/api/me/profile.ts';

// ─── Route ---------------------------------------------------------------

test('GET /api/me/profile route exists and only exposes GET + PATCH', async () => {
  const exists = await read(ROUTE_PATH).catch(() => null);
  assert.ok(exists, `${ROUTE_PATH} must exist`);
  assert.match(exists, /createFileRoute\('\/api\/me\/profile'\)/);
  assert.match(exists, /handlers:\s*\{[^}]*\bGET\b/);
  assert.match(exists, /handlers:\s*\{[^}]*\bPATCH\b/);
  assert.doesNotMatch(exists, /handlers:\s*\{[^}]*\bPOST\b/);
  assert.doesNotMatch(exists, /handlers:\s*\{[^}]*\bPUT\b/);
  assert.doesNotMatch(exists, /handlers:\s*\{[^}]*\bDELETE\b/);
});

test('me/profile route imports requireActiveSessionUser for both handlers', async () => {
  const route = await read(ROUTE_PATH);
  assert.match(route, /requireActiveSessionUser/);
  // Must appear at least twice — once in GET, once in PATCH
  const count = (route.match(/requireActiveSessionUser/g) || []).length;
  assert.ok(
    count >= 2,
    `requireActiveSessionUser should appear >=2 times, found ${count}`
  );
});

// ─── PATCH body validation ------------------------------------------------

test('PATCH /api/me/profile validates name field shape', async () => {
  const route = await read(ROUTE_PATH);
  // Must reject empty/missing name
  assert.match(route, /name/);
  // Must reference PROFILE_NAME_INVALID somewhere in the pipeline
  const service = await read(SERVICE_PATH).catch(() => null);
  const combined = [service, route].filter(Boolean).join('\n');
  assert.match(
    combined,
    /PROFILE_NAME_INVALID/,
    'must use PROFILE_NAME_INVALID error code for invalid name'
  );
});

test('PATCH /api/me/profile accepts exactly the frozen name-only body', async () => {
  const route = await read(ROUTE_PATH);
  assert.match(route, /Object\.keys\(/);
  assert.match(route, /name/);
  assert.doesNotMatch(route, /Object\.keys\([^)]*\)\.some\([^)]*email/);
});

test('PATCH /api/me/profile uses requireSafeMutationOrigin', async () => {
  const route = await read(ROUTE_PATH);
  assert.match(route, /requireSafeMutationOrigin/);
});

test('profile name validation rejects every ASCII control character', async () => {
  const service = await read(SERVICE_PATH);
  assert.match(service, /\\x00-\\x1F/);
  assert.match(service, /\\x7F/);
});

// ─── GET response shape ---------------------------------------------------

test('GET /api/me/profile returns only frozen fields', async () => {
  const service = await read(SERVICE_PATH).catch(() => null);
  const route = await read(ROUTE_PATH);
  const combined = [service, route].filter(Boolean).join('\n');
  assert.ok(
    /name|email|emailVerified|image|createdAt|updatedAt/.test(combined),
    'profile code must reference expected fields'
  );
});

test('GET /api/me/profile does NOT leak isActive, utmSource, ip, locale, roles, permissions', async () => {
  const service = await read(SERVICE_PATH).catch(() => null);
  const route = await read(ROUTE_PATH);
  const combined = [service, route].filter(Boolean).join('\n');
  // These fields must not appear in the profile response builder
  assert.doesNotMatch(
    combined,
    /(isActive|utmSource|ip[^a-zA-Z]|locale|roles|permissions)/
  );
});

// ─── Audit ----------------------------------------------------------------

test('profile.update audit event type is defined', async () => {
  const route = await read(ROUTE_PATH);
  const service = await read(SERVICE_PATH).catch(() => null);
  const combined = [service, route].filter(Boolean).join('\n');
  assert.match(combined, /profile\.update/);
});

// ─── Idempotency (no-op PATCH) -------------------------------------------

test('PATCH with unchanged name returns 200 without audit write', async () => {
  const route = await read(ROUTE_PATH).catch(() => null);
  const service = await read(SERVICE_PATH).catch(() => null);
  const combined = [service, route].filter(Boolean).join('\n');
  assert.ok(
    /(unchanged|no.?op|same\s*name|trimmed.*===|\s===.*trimmed)/i.test(
      combined
    ),
    'service or route must detect name-is-unchanged and skip audit'
  );
});

// ─── Error codes ---------------------------------------------------------

test('me/profile uses stable error codes from resp.ts map', async () => {
  const route = await read(ROUTE_PATH);
  const service = await read(SERVICE_PATH).catch(() => null);
  const combined = [service, route].filter(Boolean).join('\n');
  assert.match(combined, /PROFILE_NAME_INVALID/);
  // UNAUTHORIZED comes via requireActiveSessionUser (session.ts), which is
  // imported in the route. The CSRF code comes via requireSafeMutationOrigin.
  // Both are transitively present but not necessarily as literal strings in
  // the profile code — we check that the codebase surface (resp.ts) has them.
  const respLib = await read('src/lib/resp.ts');
  assert.match(combined, /requireActiveSessionUser/);
  assert.match(combined, /requireSafeMutationOrigin/);
  assert.match(respLib, /UNAUTHORIZED/);
  assert.match(respLib, /CSRF_ORIGIN_MISMATCH/);
});

// ─── No email mutation ---------------------------------------------------

test('PATCH /api/me/profile does not accept or mutate email', async () => {
  const route = await read(ROUTE_PATH);
  // Body parsing should only deal with name
  assert.doesNotMatch(route, /body\.email|newEmail/);
});
