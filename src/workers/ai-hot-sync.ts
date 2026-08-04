import { envConfigs } from '@/config';
import { parseAiHotFeed } from '@/modules/ai-hot/feed';
import { syncAiHotPosts } from '@/modules/ai-hot/service';

const FETCH_TIMEOUT_MS = 20_000;

function fail(message: string): never {
  console.error(`[ai-hot] ${message}`);
  process.exit(1);
}

async function main() {
  const feedUrl = envConfigs.ai_hot_rss_url;
  if (!feedUrl) {
    fail('AI_HOT_RSS_URL 未配置，无法同步');
  }
  console.log(`[ai-hot] 拉取 feed: ${feedUrl}`);

  let response: Response;
  try {
    response = await fetch(feedUrl, {
      headers: {
        accept:
          'application/rss+xml, application/xml, text/xml; q=0.9, */*; q=0.8',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    fail(
      `网络请求失败: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  if (!response.ok) {
    fail(`feed 返回 HTTP ${response.status} ${response.statusText}`);
  }

  let xml: string;
  try {
    xml = await response.text();
  } catch (error) {
    fail(
      `读取 feed 响应失败: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const items = parseAiHotFeed(xml);
  if (items.length === 0) {
    fail('未解析到任何条目（XML 无效或结构不匹配），不写入任何数据');
  }

  try {
    const result = await syncAiHotPosts(items);
    console.log(
      `[ai-hot] 同步完成：新增 ${result.inserted} 条，跳过 ${result.skipped} 条（共解析 ${items.length} 条）`
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

main();
