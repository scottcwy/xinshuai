import { createFileRoute } from '@tanstack/react-router';

import { getLatestAiHotPosts } from '@/modules/ai-hot/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import { PUBLIC_CONTENT_CACHE_HEADERS, respData } from '@/lib/resp';

/** 公开读取最新三条 AI Hot 资讯；无数据时返回空数组。 */
async function GET() {
  try {
    const posts = await getLatestAiHotPosts();
    return respData(posts, { headers: PUBLIC_CONTENT_CACHE_HEADERS });
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/ai-hot-posts')({
  server: { handlers: { GET } },
});
