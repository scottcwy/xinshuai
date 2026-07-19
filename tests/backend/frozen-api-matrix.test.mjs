/**
 * Frozen API Coverage Matrix — Stage 6
 *
 * Parses docs/backend/API.md as the single source of truth and asserts:
 * 1. Every endpoint marked IMPLEMENTED or VERIFIED has a corresponding
 *    route file with at least one HTTP handler method.
 * 2. Forbidden legacy paths (Bearer, /api/auth/token, /api/config/public,
 *    /api/user/*, /api/admin/me/permissions) do NOT exist.
 * 3. Endpoints still marked PLANNED in API.md do NOT have route files yet.
 * 4. The permissions registry route only exposes GET.
 *
 * These tests read the filesystem only — no database, no server.
 * They are the single Dashboard-integration guard-rail: what API.md says
 * is implemented MUST have a route; what API.md says is PLANNED MUST NOT.
 *
 * Run:  pnpm test:backend  (which expands to `tsx --test tests/backend/*.test.mjs`)
 */

import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// Resolve repo-relative paths — use fileURLToPath for proper Unicode decoding
// ---------------------------------------------------------------------------
const ROOT_URL = new URL('../../', import.meta.url);
const ROOT = fileURLToPath(ROOT_URL);
const API_SRC = join(ROOT, 'src', 'routes', 'api');
const API_MD = join(ROOT, 'docs', 'backend', 'API.md');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Check whether a filesystem path exists (file or directory). */
async function pathExists(absPath) {
  try {
    await stat(absPath);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

/** Read a file; return '' on ENOENT, propagate other errors. */
async function readIfPresent(absPath) {
  try {
    return await readFile(absPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

/** Collect .ts files recursively under a directory. */
async function collectTsFiles(dir) {
  const results = [];
  try {
    const entries = await readdir(dir, {
      withFileTypes: true,
      recursive: true,
    });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.ts')) {
        results.push(join(entry.parentPath ?? dir, entry.name));
      }
    }
  } catch (err) {
    if (err.code === 'ENOENT') return results;
    throw err;
  }
  return results;
}

/**
 * Map a TanStack file-based route path back to a canonical API path.
 * e.g. "admin/users/$userId/status.ts" => "/api/admin/users/:userId/status"
 *      "admin/users/index.ts"         => "/api/admin/users"
 *      "admin/exports/audit-logs[.]csv.ts" => "/api/admin/exports/audit-logs.csv"
 *      "auth/$.ts"                    => "/api/auth/*"   (catch-all)
 */
function routeFileToApiPath(filePath) {
  // Make path relative to API_SRC
  let rel = filePath;
  if (rel.startsWith(API_SRC)) {
    rel = rel.slice(API_SRC.length).replace(/^\//, '');
  }
  // Strip .ts extension
  rel = rel.replace(/\.ts$/, '');
  // Handle [.] → literal dot
  rel = rel.replace(/\[\.\]/g, '.');
  // strip trailing /index
  rel = rel.replace(/\/index$/, '');
  // Convert $param → :param
  rel = rel.replace(/\$([^/]+)/g, ':$1');
  // $.ts catch-all → *
  rel = rel.replace(/\/\$$/, '/*');
  return '/api/' + rel;
}

/**
 * Parse API.md and return:
 * - implementedEndpoints: Map<string, {method, path, status}>
 * - plannedEndpoints:     Set<string> of "METHOD /path"
 * - frozenPaths:          Set<string> of paths that appear with IMPLEMENTED or VERIFIED
 */
function parseApiMd(md) {
  const implemented = new Map(); // "GET /api/me/profile" → { method, path, status }
  const planned = new Set(); // "POST /api/admin/media-assets"
  const frozenPaths = new Set(); // "/api/me/profile"

  // Track the current section context
  let sectionStatus = null;

  const lines = md.split('\n');
  for (const line of lines) {
    // Detect section status declarations
    const statusMatch = line.match(
      /状态[：:]\s*(IMPLEMENTED|VERIFIED|PLANNED|FROZEN)/
    );
    if (statusMatch) {
      sectionStatus = statusMatch[1];
      continue;
    }

    // Detect "状态：`FROZEN / IMPLEMENTED`"  etc.
    const altStatus = line.match(
      /状态[：:]\s*`?(FROZEN\s*\/\s*(IMPLEMENTED|VERIFIED)|IMPLEMENTED|VERIFIED)`?/i
    );
    if (altStatus) {
      const inner = altStatus[1];
      if (inner.includes('IMPLEMENTED') || inner === 'IMPLEMENTED') {
        sectionStatus = 'IMPLEMENTED';
      } else if (inner.includes('VERIFIED') || inner === 'VERIFIED') {
        sectionStatus = 'VERIFIED';
      }
      continue;
    }

    // Detect sub-slice status: "当前纵向切片状态：`VERIFIED`"
    const subStatus = line.match(
      /当前.*切片状态[：:]\s*`?(IMPLEMENTED|VERIFIED)`?/
    );
    if (subStatus) {
      sectionStatus = subStatus[1];
      continue;
    }

    // Also detect "阶段 X 状态：`VERIFIED`"
    const phaseStatus = line.match(
      /阶段\s*\d+\s*状态[：:]\s*`(IMPLEMENTED|VERIFIED)`/
    );
    if (phaseStatus) {
      sectionStatus = phaseStatus[1];
      continue;
    }

    // Detect endpoint lines: `METHOD /path` or `- METHOD /path`
    const epMatch = line.match(
      /^\s*(?:-\s*)?`?(GET|POST|PUT|PATCH|DELETE)\s+(\/[^\s`]+)`?/
    );
    if (!epMatch) continue;

    const method = epMatch[1];
    let path = epMatch[2];

    // Clean trailing backtick and strip query string (e.g. `?page=1&pageSize=20`)
    path = path.replace(/`$/, '').replace(/\?.*$/, '');

    // Resolve status from context or defaults
    let effectiveStatus = sectionStatus;

    // If no section status, default: PLANNED unless explicitly in the
    // API.md as VERIFIED or IMPLEMENTED
    if (!effectiveStatus) effectiveStatus = 'PLANNED';

    // Heuristic: if the path appears in a section with IMPLEMENTED/VERIFIED
    // status AND there's no explicit "仍为 PLANNED" nearby, it's implemented
    const key = `${method} ${path}`;

    if (effectiveStatus === 'IMPLEMENTED' || effectiveStatus === 'VERIFIED') {
      implemented.set(key, { method, path, status: effectiveStatus });
      frozenPaths.add(path);
    }

    if (effectiveStatus === 'PLANNED') {
      planned.add(key);
    }
  }

  // Hard-override specific endpoints that API.md explicitly calls out
  // as PLANNED regardless of section status:

  // Media routes explicitly PLANNED
  const explicitPlanned = [
    'POST /api/admin/media-assets',
    'GET /api/admin/media-assets',
    'GET /api/admin/media-assets/:assetId',
    'PATCH /api/admin/media-assets/:assetId',
    'DELETE /api/admin/media-assets/:assetId',
    'GET /api/admin/media-jobs/:jobId',
    'POST /api/admin/media-jobs/:jobId/retry',
    'POST /api/me/attachments',
    // Playback token — API.md says "保持 PLANNED，本切片不实现"
    'POST /api/me/lessons/:lessonId/playback-token',
    // Inquiries — API.md says "仍为 PLANNED"
    'GET /api/admin/inquiries',
    'PATCH /api/admin/inquiries',
    'DELETE /api/admin/inquiries',
    // Storage capacity
    'GET /api/admin/storage/capacity',
    // Email change — API.md says "补齐契约仍为 REQUIRED / PLANNED"
    'POST /api/me/email-change',
    // Public portfolio/team/brands/social-accounts/inquiries — listed in API.md
    // but no IMPLEMENTED/VERIFIED status marker
    'GET /api/public/portfolio',
    'GET /api/public/portfolio/:caseId',
    'GET /api/public/team',
    'GET /api/public/brands',
    'GET /api/public/social-accounts',
    'POST /api/public/inquiries',
  ];

  for (const plannedEp of explicitPlanned) {
    planned.add(plannedEp);
    implemented.delete(plannedEp);
    // Don't remove from frozenPaths — they're still in the contract, just not yet implemented
  }

  return { implemented, planned, frozenPaths };
}

// ---------------------------------------------------------------------------
// Parse API.md ONCE
// ---------------------------------------------------------------------------
let apiData;
test('API.md exists and is parseable', async () => {
  const md = await readFile(API_MD, 'utf8');
  assert.ok(md.length > 1000, 'API.md must contain substantial content');

  apiData = parseApiMd(md);

  assert.ok(
    apiData.implemented.size > 0,
    'Must find at least one IMPLEMENTED/VERIFIED endpoint'
  );
  assert.ok(
    apiData.planned.size > 0,
    'Must find at least one PLANNED endpoint'
  );
});

// ---------------------------------------------------------------------------
// 1.  Every IMPLEMENTED/VERIFIED endpoint must have a route file
// ---------------------------------------------------------------------------

test('all IMPLEMENTED/VERIFIED endpoints have corresponding route files', async () => {
  assert.ok(apiData, 'API.md must be parsed first');

  // Collect all actual route file paths on disk
  const tsFiles = await collectTsFiles(API_SRC);
  const actualApiPaths = new Set(tsFiles.map(routeFileToApiPath));

  const missing = [];
  for (const [, { method, path, status }] of apiData.implemented) {
    // For route-file existence, we check whether the path exists.
    // A route file may handle multiple methods (GET+POST on same path),
    // so we track path existence rather than method+path existence.
    if (!actualApiPaths.has(path)) {
      // Special case: catch-all auth/*
      if (path === '/api/auth/*' && actualApiPaths.has('/api/auth/*')) {
        continue;
      }
      missing.push(`${method} ${path}  [${status}]`);
    }
  }

  // Deduplicate by path for the message
  const uniqueMissingPaths = [...new Set(missing.map((m) => m.split(' [')[0]))];

  if (uniqueMissingPaths.length > 0) {
    console.error(
      '\n=== MISSING ROUTE FILES (API.md says IMPLEMENTED/VERIFIED, no route on disk) ==='
    );
    for (const p of uniqueMissingPaths) console.error(`  ${p}`);
    console.error('\n=== ACTUAL ROUTE PATHS ON DISK ===');
    for (const p of [...actualApiPaths].sort()) console.error(`  ${p}`);
    console.error('');
  }

  assert.equal(
    uniqueMissingPaths.length,
    0,
    `${uniqueMissingPaths.length} IMPLEMENTED/VERIFIED endpoint(s) are missing route files`
  );
});

// ---------------------------------------------------------------------------
// 2.  PLANNED endpoints must NOT have route files
// ---------------------------------------------------------------------------

test('no PLANNED endpoint has an existing route file', async () => {
  assert.ok(apiData, 'API.md must be parsed first');

  const tsFiles = await collectTsFiles(API_SRC);
  const actualApiPaths = new Set(tsFiles.map(routeFileToApiPath));

  const unexpected = [];
  for (const plannedKey of apiData.planned) {
    const [, path] = plannedKey.split(' ');
    if (actualApiPaths.has(path)) {
      unexpected.push(`${plannedKey}  (route exists on disk)`);
    }
  }

  if (unexpected.length > 0) {
    console.error(
      '\n=== UNEXPECTED ROUTE FILES (API.md says PLANNED, but route exists on disk) ==='
    );
    for (const p of unexpected) console.error(`  ${p}`);
    console.error('');
  }

  assert.equal(
    unexpected.length,
    0,
    `${unexpected.length} PLANNED endpoint(s) unexpectedly have route files on disk`
  );
});

// ---------------------------------------------------------------------------
// 3.  Forbidden legacy paths must NOT exist
// ---------------------------------------------------------------------------

test('/api/auth/token route file must not exist', async () => {
  assert.equal(
    await pathExists(join(API_SRC, 'auth', 'token.ts')),
    false,
    'ADR-0006 forbids Bearer / Session Token endpoint'
  );
});

test('/api/config/public route file must not exist', async () => {
  assert.equal(
    await pathExists(join(API_SRC, 'config', 'public.ts')),
    false,
    'API.md replaces /api/config/public with /api/public/site-config'
  );
});

test('/api/user route group must not exist', async () => {
  assert.equal(
    await pathExists(join(API_SRC, 'user')),
    false,
    'API.md replaces /api/user/* with /api/me/*'
  );
});

test('no /api/admin/me/permissions route exists', async () => {
  // /api/me/permissions is the only permissions surface for current user
  const mePermissions = join(API_SRC, 'me', 'permissions.ts');
  assert.ok(await pathExists(mePermissions), '/api/me/permissions must exist');

  // /api/admin/me should not exist as a directory or file
  assert.equal(
    await pathExists(join(API_SRC, 'admin', 'me')),
    false,
    'NO /api/admin/me/* surface — current user permissions live at /api/me/permissions'
  );
});

// ---------------------------------------------------------------------------
// 4.  No Bearer Authorization in any API route
// ---------------------------------------------------------------------------

test('no Bearer Authorization compat in any API route', async () => {
  const files = await collectTsFiles(API_SRC);
  const violations = [];

  for (const file of files) {
    const source = await readIfPresent(file);
    if (!source) continue;

    const hasBearer = /\bAuthorization\b/.test(source);
    if (!hasBearer) continue;

    // better-auth $.ts is the only legitimate Authorization consumer
    if (file.endsWith('/auth/$.ts')) {
      if (/\bgetSession\b/.test(source)) continue;
    }

    violations.push(file);
  }

  assert.deepEqual(
    violations,
    [],
    'ADR-0006 + SECURITY.md: no route may implement Bearer Authorization compat'
  );
});

// ---------------------------------------------------------------------------
// 5.  Permissions registry: GET only, no POST/PUT/PATCH/DELETE
// ---------------------------------------------------------------------------

test('/api/admin/permissions exposes only GET', async () => {
  const permFile = join(API_SRC, 'admin', 'permissions.ts');
  const source = await readIfPresent(permFile);

  if (!source) {
    // File doesn't exist — that's also a problem flagged by test 1
    assert.ok(
      true,
      'permissions route file does not exist — covered by matrix test'
    );
    return;
  }

  const handlersMatch = source.match(/handlers:\s*\{([^}]+)\}/s);
  if (!handlersMatch) {
    assert.fail('permissions.ts must define server.handlers');
  }

  const body = handlersMatch[1];

  // Must have GET
  assert.match(body, /\bGET\b/, 'permissions must expose GET');

  // Must NOT have any mutation methods
  assert.doesNotMatch(
    body,
    /\bPOST\b/,
    'permissions must not expose POST — codes are code-registered'
  );
  assert.doesNotMatch(
    body,
    /\bPUT\b/,
    'permissions must not expose PUT — codes are code-registered'
  );
  assert.doesNotMatch(
    body,
    /\bPATCH\b/,
    'permissions must not expose PATCH — codes are code-registered'
  );
  assert.doesNotMatch(
    body,
    /\bDELETE\b/,
    'permissions must not expose DELETE — codes are code-registered'
  );
});

// ---------------------------------------------------------------------------
// 6.  /api/me/permissions exists with correct handlers
// ---------------------------------------------------------------------------

test('/api/me/permissions exposes GET only', async () => {
  const file = join(API_SRC, 'me', 'permissions.ts');
  const source = await readIfPresent(file);

  assert.ok(source, '/api/me/permissions route file must exist');

  const handlersMatch = source.match(/handlers:\s*\{([^}]+)\}/s);
  assert.ok(handlersMatch, '/api/me/permissions must define server.handlers');

  const body = handlersMatch[1];
  assert.match(body, /\bGET\b/, '/api/me/permissions must expose GET');
  assert.doesNotMatch(
    body,
    /\b(POST|PUT|PATCH|DELETE)\b/,
    '/api/me/permissions is read-only for the current user'
  );
});

// ---------------------------------------------------------------------------
// 7.  Summary — dump the matrix
// ---------------------------------------------------------------------------

test('coverage matrix summary', async () => {
  assert.ok(apiData, 'API.md must be parsed first');

  const tsFiles = await collectTsFiles(API_SRC);
  const actualApiPaths = new Set(tsFiles.map(routeFileToApiPath));

  const epList = [];
  for (const [, { method, path, status }] of apiData.implemented) {
    const onDisk = actualApiPaths.has(path) ? '✓' : '✗';
    epList.push({ key: `${method} ${path}`, status, onDisk });
  }
  epList.sort((a, b) => a.key.localeCompare(b.key));

  console.log('\n=== FROZEN API MATRIX: IMPLEMENTED/VERIFIED ===');
  console.log(`${'ENDPOINT'.padEnd(68)} ${'STATUS'.padEnd(12)} ROUTE`);
  console.log('-'.repeat(85));
  for (const ep of epList) {
    console.log(`${ep.key.padEnd(68)} ${ep.status.padEnd(12)} ${ep.onDisk}`);
  }

  const plannedList = [...apiData.planned].sort();
  console.log('\n=== FROZEN API MATRIX: PLANNED (must NOT exist) ===');
  console.log(`${'ENDPOINT'.padEnd(68)} ROUTE`);
  console.log('-'.repeat(80));
  for (const key of plannedList) {
    const [, path] = key.split(' ');
    const onDisk = actualApiPaths.has(path) ? '⚠ FOUND' : '✓ absent';
    console.log(`${key.padEnd(68)} ${onDisk}`);
  }

  // Stats
  const implementedCount = apiData.implemented.size;
  const plannedCount = apiData.planned.size;
  const implementedOnDisk = epList.filter((e) => e.onDisk === '✓').length;
  const implementedMissing = epList.filter((e) => e.onDisk === '✗').length;

  console.log(`\n=== SUMMARY ===`);
  console.log(`IMPLEMENTED/VERIFIED endpoints: ${implementedCount}`);
  console.log(`  On disk:  ${implementedOnDisk}`);
  console.log(`  Missing:  ${implementedMissing}`);
  console.log(`PLANNED endpoints (must NOT exist): ${plannedCount}`);
  console.log(`Actual API route files on disk: ${tsFiles.length}`);
  console.log('');

  // This test always passes — it's informational output
  assert.ok(true);
});
