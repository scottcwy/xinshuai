import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

async function exists(path) {
  await access(new URL(path, root));
}

async function read(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('ai-hot sync pipeline is wired: script, parser, dedup writer, public read', async () => {
  const packageJson = JSON.parse(await read('package.json'));
  assert.equal(
    packageJson.scripts['ai-hot:sync'],
    'tsx scripts/with-env.ts tsx src/workers/ai-hot-sync.ts'
  );
  assert.match(packageJson.dependencies['fast-xml-parser'] || '', /^[\^~]?5\./);

  await Promise.all([
    exists('src/workers/ai-hot-sync.ts'),
    exists('src/modules/ai-hot/feed.ts'),
    exists('src/modules/ai-hot/service.ts'),
    exists('src/routes/api/public/ai-hot-post.ts'),
    exists('src/routes/api/public/ai-hot-posts.ts'),
  ]);

  const feed = await read('src/modules/ai-hot/feed.ts');
  assert.match(feed, /parseAiHotFeed/);
  assert.match(feed, /aiHotSlug/);
  assert.match(feed, /fast-xml-parser/);

  const service = await read('src/modules/ai-hot/service.ts');
  assert.match(service, /syncAiHotPosts/);
  assert.match(service, /getLatestAiHotPost/);
  assert.match(service, /getLatestAiHotPosts/);
  assert.match(service, /eq\(post\.slug, slug\)/);
  assert.match(service, /PostStatus\.PUBLISHED/);
  // 不新增业务表：复用现有 post 表，按 slug 去重
  assert.match(service, /from\(post\)/);

  const worker = await read('src/workers/ai-hot-sync.ts');
  assert.match(worker, /process\.exit\(1\)/);
  assert.match(worker, /未解析到任何条目/);

  const route = await read('src/routes/api/public/ai-hot-post.ts');
  assert.match(route, /createFileRoute\('\/api\/public\/ai-hot-post'\)/);
  assert.match(route, /NOT_FOUND/);

  const listRoute = await read('src/routes/api/public/ai-hot-posts.ts');
  assert.match(listRoute, /createFileRoute\('\/api\/public\/ai-hot-posts'\)/);
  assert.match(listRoute, /getLatestAiHotPosts/);

  const postsService = await read('src/modules/posts/service.ts');
  assert.match(postsService, /AI_HOT = 'ai-hot'/);

  const config = await read('src/config/index.ts');
  assert.match(config, /AI_HOT_RSS_URL/);
  assert.match(config, /aihot\.virxact\.com\/feed\.xml/);
});

test('ai-hot public contract is frozen: id/title/description/publishedAt/url, published only', async () => {
  const service = await read('src/modules/ai-hot/service.ts');
  assert.match(service, /AiHotPostContract/);
  assert.match(service, /id: string/);
  assert.match(service, /title: string/);
  assert.match(service, /description: string/);
  assert.match(service, /publishedAt: string/);
  assert.match(service, /url: string/);
  // 未发布不返回：只查 published
  assert.match(service, /eq\(post\.status, PostStatus\.PUBLISHED\)/);
});

test('ai-hot list contract returns the newest three published posts', async () => {
  const service = await read('src/modules/ai-hot/service.ts');
  const route = await read('src/routes/api/public/ai-hot-posts.ts');

  assert.match(service, /getLatestAiHotPosts/);
  assert.match(
    service,
    /\.orderBy\(desc\(post\.createdAt\), desc\(post\.id\)\)/
  );
  assert.match(service, /\.limit\(3\)/);
  assert.match(route, /respData\(posts/);
});
