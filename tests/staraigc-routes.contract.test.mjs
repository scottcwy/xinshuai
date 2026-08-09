import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = async (path) =>
  readFile(new URL(path, root), 'utf8').catch((error) =>
    error.code === 'ENOENT' ? '' : Promise.reject(error)
  );

test('all P0 route files mount dedicated StarAIGC blocks', async () => {
  const routes = [
    'about.tsx',
    'team/index.tsx',
    'team/$id.tsx',
    'portfolio/index.tsx',
    'portfolio/$id.tsx',
    'academy/index.tsx',
    'contact.tsx',
  ];
  for (const route of routes) {
    const source = await read(`src/routes/${route}`);
    assert.match(source, /@\/blocks\/staraigc\//, route);
    assert.match(source, /createFileRoute/, route);
  }

  const academyLayout = await read('src/routes/academy.tsx');
  assert.match(academyLayout, /staraigcHead/);
});

test('dynamic routes pass route ids to API-backed detail blocks', async () => {
  const [teamRoute, portfolioRoute, teamBlock, portfolioBlock] =
    await Promise.all([
      read('src/routes/team/$id.tsx'),
      read('src/routes/portfolio/$id.tsx'),
      read('src/blocks/staraigc/team-page.tsx'),
      read('src/blocks/staraigc/portfolio-page.tsx'),
    ]);
  assert.match(teamRoute, /memberId=\{Route\.useParams\(\)\.id\}/);
  assert.match(portfolioRoute, /caseId=\{Route\.useParams\(\)\.id\}/);
  assert.match(teamBlock, /团队成员不存在或暂时无法加载/);
  assert.match(portfolioBlock, /案例不存在或暂时无法加载/);
});

test('contact form submits approved fields through the inquiry API', async () => {
  const source = await read('src/components/staraigc/contact-form.tsx');
  for (const label of [
    '邮箱',
    '姓名',
    '公司名称',
    '服务类型',
    '预算范围',
    '需求描述',
  ])
    assert.match(source, new RegExp(label));
  assert.match(source, /apiPost\('\/api\/public\/inquiries'/);
  assert.match(source, /咨询已提交，我们会尽快与你联系。/);
  assert.match(source, /输入已保留/);
  assert.doesNotMatch(source, /mailto:/);
  assert.doesNotMatch(source, /已为你打开邮件客户端/);
});

test('sitemap lists /portfolio and active case detail URLs', async () => {
  const sitemap = await read('src/routes/sitemap[.]xml.ts');

  // /portfolio is a static path, so it is listed even with no active case or
  // when the DB is unreachable.
  const staticPaths =
    sitemap.match(/STATIC_PATHS = \[([\s\S]*?)\];/)?.[1] ?? '';
  assert.match(staticPaths, /'\/portfolio'/);

  // Active public cases (isActive=true, not deleted) become /portfolio/:id
  // entries with updatedAt as lastmod.
  assert.match(sitemap, /eq\(portfolioCase\.isActive, true\)/);
  assert.match(sitemap, /isNull\(portfolioCase\.deletedAt\)/);
  assert.match(sitemap, /`\/portfolio\/\$\{row\.id\}`/);
  assert.match(
    sitemap,
    /lastModified: new Date\(row\.updatedAt\)\.toISOString\(\)/
  );

  // Static paths are emitted before the DB-backed try block, so /portfolio
  // survives an empty or unreachable database.
  assert.ok(
    sitemap.indexOf("'/portfolio'") < sitemap.indexOf('await db()'),
    '/portfolio must be emitted before DB-backed case entries'
  );
});
