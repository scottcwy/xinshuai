import { envConfigs } from '@/config';
import { isHttpUrl, parseAiHotFeed } from '@/modules/ai-hot/feed';
import { syncAiHotPosts } from '@/modules/ai-hot/service';

const FETCH_TIMEOUT_MS = 20_000;
/** 手动跟随重定向的最大跳数；默认 fetch 可无限跟随，超限视为失败。 */
const MAX_REDIRECTS = 3;
/** 响应体大小上限（2MB）；超限直接失败退出，不进入解析。 */
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

function fail(message: string): never {
  console.error(`[ai-hot] ${message}`);
  process.exit(1);
}

/**
 * 拉取 feed：逐跳手动跟随重定向，每跳校验 http(s) 协议并限制跳数，
 * 总耗时受单个 AbortController 超时约束，避免 SSRF 到内网/文件协议。
 */
async function fetchFeed(feedUrl: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    let currentUrl = feedUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(currentUrl, {
        headers: {
          accept:
            'application/rss+xml, application/xml, text/xml; q=0.9, */*; q=0.8',
        },
        redirect: 'manual',
        signal: controller.signal,
      });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel().catch(() => {});
        const nextUrl = new URL(location, currentUrl);
        if (!isHttpUrl(nextUrl.toString())) {
          fail(`feed 重定向到非 http(s) 地址：${nextUrl.toString()}`);
        }
        currentUrl = nextUrl.toString();
        continue;
      }
      return response;
    }
    fail(`feed 重定向次数超过上限（${MAX_REDIRECTS} 次）`);
  } finally {
    clearTimeout(timeout);
  }
}

/** 流式读取响应体并限制大小：超限报错退出，不把超大响应读进内存。 */
async function readTextLimited(response: Response): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    fail(`feed 响应超过大小上限（${MAX_RESPONSE_BYTES} 字节）`);
  }
  const body = response.body;
  if (!body) {
    fail('feed 响应无响应体');
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        fail(`feed 响应超过大小上限（${MAX_RESPONSE_BYTES} 字节）`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const feedUrl = envConfigs.ai_hot_rss_url;
  if (!feedUrl) {
    fail('AI_HOT_RSS_URL 未配置，无法同步');
  }
  if (!isHttpUrl(feedUrl)) {
    fail(`AI_HOT_RSS_URL 必须为 http(s) 地址：${feedUrl}`);
  }
  console.log(`[ai-hot] 拉取 feed: ${feedUrl}`);

  let response: Response;
  try {
    response = await fetchFeed(feedUrl);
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
    xml = await readTextLimited(response);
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
