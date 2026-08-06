import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) =>
  readFile(new URL(path, root), 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });

test('academy parent renders its catalog and nested routes through an outlet', async () => {
  const [layout, catalog] = await Promise.all([
    read('src/routes/academy.tsx'),
    read('src/routes/academy/index.tsx'),
  ]);

  assert.match(layout, /Outlet/);
  assert.match(layout, /<Outlet\s*\/>/);
  assert.match(catalog, /createFileRoute\('\/academy\/'\)/);
  assert.match(catalog, /AcademyPageBlock/);
  assert.doesNotMatch(layout, /AcademyPageBlock/);
});

test('learner profile navigation points to the canonical settings page', async () => {
  const sources = await Promise.all([
    read('src/components/learner/learner-shell.tsx'),
    read('src/components/site-header.tsx'),
    read('src/components/site-user-menu.tsx'),
    read('src/blocks/footer.tsx'),
    read('src/blocks/cta.tsx'),
    read('src/blocks/hero.tsx'),
  ]);

  for (const source of sources) {
    assert.match(source, /settings\/profile/);
    assert.doesNotMatch(source, /href(?:=|:) ['"]\/settings['"]/);
  }
});

test('admin authorization failure uses a dedicated forbidden destination', async () => {
  const [route, forbidden] = await Promise.all([
    read('src/routes/admin/route.tsx'),
    read('src/routes/forbidden.tsx'),
  ]);

  assert.match(route, /unauthorizedRedirect="\/forbidden"/);
  assert.equal(forbidden.length > 0, true);
  assert.match(forbidden, /createFileRoute\('\/forbidden'\)/);
  assert.match(forbidden, /无权访问/);
});

test('admin home navigation stays in the current tab', async () => {
  const route = await read('src/routes/admin/route.tsx');

  assert.match(
    route,
    /href: '\/', label: m\['common\.systems\.home'\]\(\), icon: Home/
  );
  assert.doesNotMatch(route, /newTab:\s*true/);
});

test('admin page permission failures use the same forbidden destination', async () => {
  const layout = await read('src/components/app-layout.tsx');

  assert.match(
    layout,
    /if \(!hasRequiredPermission \|\| !hasPagePermission\)[\s\S]*router\.push\(unauthorizedRedirect\)/
  );
  assert.match(layout, /hasPagePermission,\s*\n\s*\]\);/);
});
