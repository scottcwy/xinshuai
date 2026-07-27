import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('unregistered admin child routes fail closed instead of rendering legacy pages', async () => {
  const layout = await read('src/components/app-layout.tsx');
  const route = await read('src/routes/admin/route.tsx');

  assert.match(layout, /failClosedUnknownRoutes/);
  assert.match(layout, /AdminUnavailableRouteState/);
  assert.match(route, /failClosedUnknownRoutes/);
});

test('page permission denial is resolved before route-owned page content', async () => {
  const layout = await read('src/components/app-layout.tsx');
  const denied = layout.indexOf(
    'if (pagePermissionGate && !hasPagePermission)'
  );

  assert.ok(denied >= 0);
  assert.doesNotMatch(layout, /pageContract/);
});

test('registered admin routes keep their page UI reachable', async () => {
  const layout = await read('src/components/app-layout.tsx');
  const cases = await read('src/routes/admin/cases.tsx');
  const orders = await read('src/routes/admin/course-orders.tsx');

  assert.doesNotMatch(layout, /if \(pageContract\)/);
  assert.doesNotMatch(cases, /AdminContractRoutePage/);
  assert.match(cases, /\/api\/admin\/portfolio/);
  assert.doesNotMatch(orders, /AdminContractRoutePage/);
  assert.match(orders, /\/api\/admin\/course-orders/);
});

test('course detail is explicitly registered instead of relying on prefix matching', async () => {
  const route = await read('src/routes/admin/route.tsx');

  assert.match(
    route,
    /href: '\/admin\/courses\/\:courseId', permissions: \['courses\.read'\]/
  );
});

test('course list is an index route so the detail route renders independently', async () => {
  const indexRouteExists = await read(
    'src/routes/admin/courses/index.tsx'
  ).then(
    () => true,
    () => false
  );
  const parentListRouteExists = await read('src/routes/admin/courses.tsx').then(
    () => true,
    () => false
  );

  assert.equal(indexRouteExists, true);
  assert.equal(parentListRouteExists, false);
});
