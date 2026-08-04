/**
 * Frozen taxonomy/category contract.
 *
 * The taxonomy slice (service + /api/admin/categories + admin page) had zero
 * test coverage. These static assertions pin the API surface, permission
 * codes, validation boundaries, and the service/page wiring so behavior tests
 * (edge-taxonomy-behavior) can focus on real DB semantics.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

const ROUTE = 'src/routes/api/admin/categories.ts';
const SERVICE = 'src/modules/taxonomy/service.ts';
const PAGE = 'src/routes/admin/categories.tsx';

test('categories API exposes only the frozen REST surface with read/write permissions', async () => {
  const route = await read(ROUTE);

  assert.match(route, /createFileRoute\('\/api\/admin\/categories'\)/);
  assert.match(route, /handlers:\s*\{\s*GET,\s*POST,\s*PUT,\s*DELETE\s*\}/);
  assert.match(
    route,
    /requireAdminPermission\(request, 'site-content\.read'\)/
  );
  assert.match(
    route,
    /requireAdminPermission\(request, 'site-content\.write'\)/
  );
  assert.match(route, /requireSafeMutationOrigin/);
  // No wildcard handlers or unregistered routes.
  assert.doesNotMatch(route, /handlers:\s*\{[^}]*\bPATCH\b/);
});

test('categories API reads support pagination, search and the all=true dropdown projection', async () => {
  const route = await read(ROUTE);

  assert.match(route, /searchParams\.get\('page'\)/);
  assert.match(route, /searchParams\.get\('pageSize'\)/);
  assert.match(route, /searchParams\.get\('search'\)/);
  assert.match(route, /searchParams\.get\('all'\) === 'true'/);
  assert.match(route, /respPage\(items, total\)/);
  assert.match(route, /taxonomyService\.getAll\('category'\)/);
  assert.match(route, /taxonomyService\.list\(/);
});

test('categories API rejects invalid mutation payloads with VALIDATION_ERROR', async () => {
  const route = await read(ROUTE);

  // POST: slug + title required.
  assert.match(route, /if \(!slug \|\| !title\)/);
  assert.match(route, /respErr\('VALIDATION_ERROR', '请填写 slug 和标题'\)/);
  // PUT: id required.
  assert.match(route, /if \(!id\)/);
  assert.match(route, /respErr\('VALIDATION_ERROR', '缺少 ID'\)/);
  // DELETE: id query param required.
  assert.match(route, /searchParams\.get\('id'\)/);
  assert.match(route, /respErr\('VALIDATION_ERROR', '缺少 ID'\)/);
});

test('taxonomy service owns create/list/update/remove with published-by-default semantics', async () => {
  const service = await read(SERVICE);

  assert.match(service, /export async function list\(/);
  assert.match(service, /export async function getAll\(/);
  assert.match(service, /export async function create\(/);
  assert.match(service, /export async function update\(/);
  assert.match(service, /export async function remove\(/);
  // Create always starts published.
  assert.match(service, /status:\s*TaxonomyStatus\.PUBLISHED/);
  // List defaults to published when no status filter is given.
  assert.match(
    service,
    /conditions\.push\(eq\(taxonomy\.status, TaxonomyStatus\.PUBLISHED\)\)/
  );
  // Remove is a soft archive, not a hard delete.
  assert.match(service, /set\(\{ status: TaxonomyStatus\.ARCHIVED \}\)/);
  assert.doesNotMatch(service, /delete\(taxonomy\)/);
  // Slugs are normalized to lowercase on create and update.
  assert.match(service, /slug: data\.slug\.toLowerCase\(\)/);
  assert.match(service, /updateData\.slug = updateData\.slug\.toLowerCase\(\)/);
});

test('admin categories page consumes the same API surface the route exposes', async () => {
  const page = await read(PAGE);

  assert.match(page, /apiGet<PageResult<Category>>\(/);
  assert.match(page, /pageQuery\('\/api\/admin\/categories'/);
  assert.match(page, /apiPost\('\/api\/admin\/categories'/);
  assert.match(page, /apiPut\('\/api\/admin\/categories'/);
  assert.match(page, /apiDelete\(`\/api\/admin\/categories\?id=/);
  // Page edits carry id + status so the state machine is reachable from UI.
  assert.match(page, /status/);
});

test('taxonomy schema keeps a unique slug and a type/status index in every dialect', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    const block = schema.slice(
      schema.indexOf(`export const taxonomy = table(`),
      schema.indexOf(`export const taxonomy = table(`) + 1200
    );
    assert.match(
      block,
      /slug: (text|varchar191)\('slug'\)\.unique\(\)\.notNull\(\)/
    );
    assert.match(block, /index\('idx_taxonomy_type_status'\)/);
  }
});
