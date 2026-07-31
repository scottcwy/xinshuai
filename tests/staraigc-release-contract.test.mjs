import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('public landing starts secondary content requests with the home request', async () => {
  const landing = await read('src/blocks/staraigc/landing.tsx');
  const componentBody = landing.slice(
    landing.indexOf('export function StarAIGCLanding()'),
    landing.indexOf('\n}', landing.indexOf('export function StarAIGCLanding()'))
  );

  assert.match(componentBody, /usePublicHomeContent\(\)/);
  assert.match(componentBody, /usePublicPortfolio\(\)/);
  assert.match(componentBody, /usePublicBrands\(\)/);
});

test('public queries define an explicit freshness window', async () => {
  const [client, academy, detail] = await Promise.all([
    read('src/lib/staraigc-public-content.ts'),
    read('src/blocks/staraigc/academy-page.tsx'),
    read('src/blocks/staraigc/academy-course-page.tsx'),
  ]);

  assert.match(client, /PUBLIC_CONTENT_QUERY_OPTIONS/);
  assert.match(client, /staleTime:\s*60_000/);
  assert.match(client, /gcTime:\s*10 \* 60_000/);
  assert.match(academy, /PUBLIC_CONTENT_QUERY_OPTIONS/);
  assert.match(detail, /PUBLIC_CONTENT_QUERY_OPTIONS/);
});

test('successful public content routes opt into short shared caching', async () => {
  const routePaths = [
    'src/routes/api/public/home-content.ts',
    'src/routes/api/public/site-config.ts',
    'src/routes/api/public/courses.ts',
    'src/routes/api/public/courses/$courseId.ts',
    'src/routes/api/public/portfolio.ts',
    'src/routes/api/public/portfolio/$caseId.ts',
    'src/routes/api/public/team.ts',
    'src/routes/api/public/brands.ts',
    'src/routes/api/public/social-accounts.ts',
  ];
  const sources = await Promise.all(routePaths.map(read));

  for (const source of sources) {
    assert.match(source, /PUBLIC_CONTENT_CACHE_HEADERS/);
  }
});

test('Chinese is the base locale and the unprefixed public URL', async () => {
  const [settings, vite, envExample, config, rootRoute, homeRoute, meta, blog] =
    await Promise.all([
      read('project.inlang/settings.json'),
      read('vite.config.ts'),
      read('.env.example'),
      read('src/config/index.ts'),
      read('src/routes/__root.tsx'),
      read('src/routes/index.tsx'),
      read('src/lib/staraigc-meta.ts'),
      read('src/routes/blog/index.tsx'),
    ]);

  assert.match(settings, /"baseLocale":\s*"zh"/);
  assert.match(settings, /"locales":\s*\["zh",\s*"en"\]/);
  assert.match(vite, /\[\s*'zh',\s*'\/'\s*\]/);
  assert.match(vite, /\[\s*'en',\s*'\/en/);
  assert.ok(
    vite.indexOf("['en', '/en/:path(.*)?']") <
      vite.indexOf("['zh', '/:path(.*)?']"),
    'the explicit English prefix must match before the broad Chinese pattern'
  );
  assert.match(envExample, /VITE_DEFAULT_LOCALE=zh/);
  assert.match(config, /VITE_DEFAULT_LOCALE'\) \?\? 'zh'/);
  assert.match(
    rootRoute,
    /<html lang=\{getLocale\(\)\} suppressHydrationWarning>/
  );
  assert.match(homeRoute, /loaderData\?\.locale \?\? 'zh'/);
  assert.match(homeRoute, /urlFor\('zh'\)/);
  assert.match(meta, /href\('zh'\)/);
  assert.match(blog, /urlFor\(locale \?\? 'zh'\)/);
});

test('third-party integrations mount only after hydration', async () => {
  const rootRoute = await read('src/routes/__root.tsx');
  const rootComponent = rootRoute.slice(
    rootRoute.indexOf('function RootComponent'),
    rootRoute.indexOf('function HydratedIntegrations')
  );

  assert.match(rootRoute, /function HydratedIntegrations/);
  assert.match(rootRoute, /useEffect\(\(\) => setHydrated\(true\), \[\]\)/);
  assert.match(rootRoute, /if \(!hydrated\) return null/);
  assert.match(rootRoute, /<HydratedIntegrations analytics=\{analytics\} \/>/);
  assert.doesNotMatch(
    rootComponent,
    /<GoogleAnalytics|<Plausible|<CustomerService/
  );
});

test('dynamic Academy detail remains a separate route from the catalog', async () => {
  const [route, detail, catalog] = await Promise.all([
    read('src/routes/academy/$courseId.tsx'),
    read('src/blocks/staraigc/academy-course-page.tsx'),
    read('src/blocks/staraigc/academy-page.tsx'),
  ]);

  assert.match(route, /createFileRoute\('\/academy\/\$courseId'\)/);
  assert.match(detail, /api\/public\/courses\/\$\{courseId\}/);
  assert.match(detail, /staraigc-academy-detail/);
  assert.doesNotMatch(detail, /staraigc-course-list/);
  assert.match(catalog, /staraigc-course-list/);
});
