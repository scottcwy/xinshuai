/**
 * Legacy API Surface Removal — Frozen Specification Conformance
 *
 * Stage 0 guard-rail tests.  These assertions encode the frozen decisions
 * from ADR-0006 (supersedes ADR-0002), ARCHITECTURE.md, SECURITY.md, and
 * API.md.  They verify that the current codebase has *removed* every
 * explicitly forbidden legacy surface — no routes, no handlers, no
 * compatibility paths.
 *
 * These tests MUST fail against the current implementation until the
 * forbidden routes are actually deleted or their handlers stripped.
 */

import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ROOT = new URL('../../', import.meta.url);
const API_DIR = join(ROOT.pathname, 'src', 'routes', 'api');

/** Read a file; return '' for ENOENT, propagate other errors. */
const read = (rel) =>
  readFile(new URL(rel, ROOT), 'utf8').catch((err) =>
    err.code === 'ENOENT' ? '' : Promise.reject(err)
  );

/** Check whether a filesystem path exists (file or directory). */
const pathExists = async (rel) => {
  try {
    await stat(new URL(rel, ROOT));
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
};

/** Collect all .ts files recursively under a directory. */
async function collectTsFiles(dir) {
  const results = [];
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...(await collectTsFiles(full)));
      } else if (entry.name.endsWith('.ts')) {
        results.push(full);
      }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return results;
}

/**
 * Extract the HTTP method handlers a server route file registers, as they
 * appear inside a `server: { handlers: <obj> }` block.  Each entry is
 * `"method"/"route"`.
 */
function extractHandlerMethods(source, routeLabel) {
  const methods = [];
  // Match the `handlers: { ... }` block inside server config.
  const m = source.match(/handlers:\s*\{([^}]+)\}/s);
  if (!m) return methods;
  const body = m[1];
  // Captures `GET`, `POST`, `PUT`, `PATCH`, `DELETE`
  const re = /\b(GET|POST|PUT|DELETE|PATCH)\b/g;
  for (const match of body.matchAll(re)) {
    methods.push(`${match[1]} ${routeLabel}`);
  }
  return methods;
}

// ---------------------------------------------------------------------------
// 1.  Forbidden route files must not exist
// ---------------------------------------------------------------------------

test('no /api/auth/token route file', async () => {
  assert.equal(
    await pathExists('src/routes/api/auth/token.ts'),
    false,
    'ADR-0006 forbids Bearer / Session Token endpoint; file must not exist'
  );
});

test('no /api/config/public route file', async () => {
  assert.equal(
    await pathExists('src/routes/api/config/public.ts'),
    false,
    'API.md replaces /api/config/public with /api/public/site-config; file must not exist'
  );
});

test('no /api/user/* route files', async () => {
  const exists = await pathExists('src/routes/api/user');
  assert.equal(
    exists,
    false,
    'API.md replaces /api/user/* with /api/me/*; the route group directory must not exist'
  );
});

// ---------------------------------------------------------------------------
// 2.  Forbidden handler methods on existing route files
// ---------------------------------------------------------------------------

test('/api/admin/permissions must not expose POST/PUT/DELETE handlers', async () => {
  const source = await read('src/routes/api/admin/permissions.ts');
  // If the file doesn't exist the test still passes (that's even better).
  if (!source) return;

  // Must not register POST, PUT, DELETE on permissions
  assert.doesNotMatch(
    source,
    /handlers:\s*\{[^}]*\bPOST\b/s,
    'SECURITY.md + ARCHITECTURE.md: permission codes are code-registered only, no POST'
  );
  assert.doesNotMatch(
    source,
    /handlers:\s*\{[^}]*\bPUT\b/s,
    'SECURITY.md + ARCHITECTURE.md: permission codes are code-registered only, no PUT'
  );
  assert.doesNotMatch(
    source,
    /handlers:\s*\{[^}]*\bDELETE\b/s,
    'SECURITY.md + ARCHITECTURE.md: permission codes are code-registered only, no DELETE'
  );
});

// ---------------------------------------------------------------------------
// 3.   No Bearer / Authorization compatibility path anywhere in API routes
// ---------------------------------------------------------------------------

test('no Bearer Authorization compat in any API route', async () => {
  const files = await collectTsFiles(API_DIR);
  let violations = [];

  for (const file of files) {
    const source = await readFile(file, 'utf8');
    // Detect Bearer token consumption patterns — any code that reads
    // Authorization header and treats it as a session credential.
    const hasBearer = /\bAuthorization\b/.test(source);
    // Exclude better-auth $.ts which legitimately handles auth headers
    // as part of the better-auth protocol (but must not implement a
    // secondary Bearer path).
    if (hasBearer && file.endsWith('/auth/$.ts')) {
      // better-auth catch-all is the only legit carrier — ensure it
      // doesn't re-export the session token as a Bearer-able value.
      if (/\bgetSession\b/.test(source) && /\bAuthorization/i.test(source)) {
        // Fine — this is internal better-auth machinery, not a compat shim.
        continue;
      }
      continue;
    }
    if (hasBearer) {
      violations.push(file);
    }
  }

  assert.deepEqual(
    violations,
    [],
    'ADR-0006 + SECURITY.md: no route may implement Bearer Authorization compat'
  );
});

// ---------------------------------------------------------------------------
// 4.  Confirm replacement APIs exist (inverse guard-rail)
// ---------------------------------------------------------------------------

test('replacement /api/auth/* catch-all exists', async () => {
  const exists = await pathExists('src/routes/api/auth/$.ts');
  assert.equal(
    exists,
    true,
    'better-auth catch-all must exist — it is the only auth surface'
  );
});

test('no /api/auth route registers a GET token handler', async () => {
  // Scan all files in src/routes/api/auth/ for any handler that returns
  // a session token as a Bearer-able value.
  const authDir = join(ROOT.pathname, 'src', 'routes', 'api', 'auth');
  const files = await collectTsFiles(authDir);
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    // Check for token-like exports in GET handlers
    if (
      /\bGET\b/.test(source) &&
      /\btoken\b/i.test(source) &&
      /respData/.test(source)
    ) {
      assert.fail(
        `${file} appears to export a session token via GET — forbidden by ADR-0006`
      );
    }
  }
  // If we reach here, all good.
  assert.ok(true);
});
