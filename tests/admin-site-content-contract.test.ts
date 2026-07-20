import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('site content routes use the real workflow page instead of a contract placeholder', async () => {
  const [siteConfig, homeContent, page] = await Promise.all([
    read('src/routes/admin/site-config.tsx'),
    read('src/routes/admin/home-content.tsx'),
    read('src/routes/admin/-site-content-page.tsx'),
  ]);

  for (const source of [siteConfig, homeContent]) {
    assert.match(source, /SiteContentPage/);
    assert.doesNotMatch(source, /AdminContractRoutePage/);
  }
  for (const endpoint of ['/preview', '/publish', '/versions', '/rollback']) {
    assert.match(page, new RegExp(endpoint.replace('/', '\\/')));
  }
  assert.match(page, /草稿/);
  assert.match(page, /useQuery/);
  assert.match(page, /useMutation/);
});

test('site content publish and rollback retain versions, risk context, and conflicts', async () => {
  const page = await read('src/routes/admin/-site-content-page.tsx');
  const editor = await read('src/routes/admin/-site-content-editor.tsx');
  const types = await read('src/routes/admin/-site-content-types.ts');

  assert.match(page, /version/);
  assert.match(page, /sourceVersion/);
  assert.match(page, /currentPassword/);
  assert.match(page, /AdminConflictState/);
  assert.match(page, /AdminErrorState/);
  assert.match(page, /queryClient\.invalidateQueries/);
  assert.match(page, /目标版本/);
  assert.match(page, /操作后果/);
  assert.match(page, /SiteContentDraftEditor/);
  assert.match(page, /HomeContentDraftEditor/);
  assert.match(editor, /apiPut/);
  assert.match(editor, /siteConfigDraftSchema/);
  assert.match(editor, /homeContentDraftSchema/);
  assert.match(types, /siteConfigDraftSchema/);
  assert.match(types, /homeContentDraftSchema/);
});

test('fixed site content schemas reject unsafe links and unknown fields', async () => {
  const types = await import('../src/routes/admin/-site-content-types');

  const siteConfig = types.normalizeSiteConfigDraft({
    brandName: '浮光AIGC',
    contactEmail: 'hello@staraigc.cn',
    footerText: '浮光AIGC',
    inquiryServices: [
      { id: 'ai-workflow', label: '企业 AI 工作流', sortOrder: 0 },
    ],
  });
  assert.equal(types.siteConfigDraftSchema.safeParse(siteConfig).success, true);

  const home = types.normalizeHomeContentDraft({});
  assert.equal(types.homeContentDraftSchema.safeParse(home).success, true);
  assert.equal(
    types.homeContentDraftSchema.safeParse({
      ...home,
      hero: {
        ...home.hero,
        primaryAction: {
          ...home.hero.primaryAction,
          href: 'javascript:alert(1)',
        },
      },
    }).success,
    false
  );
  assert.equal(
    types.homeContentDraftSchema.safeParse({ ...home, unexpected: true })
      .success,
    false
  );
});

test('site content writes preserve form input after failure and disable duplicate submits', async () => {
  const page = await read('src/routes/admin/-site-content-page.tsx');

  assert.match(page, /publishMutation\.variables|rollbackMutation\.variables/);
  assert.match(page, /isPending/);
  assert.match(page, /onRetry/);
  assert.match(page, /onReload/);
  assert.doesNotMatch(page, /onError:\s*\(\)\s*=>\s*form\.reset/);
});
