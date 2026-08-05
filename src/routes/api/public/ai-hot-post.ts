import { createFileRoute } from '@tanstack/react-router';

import { getLatestAiHotPost } from '@/modules/ai-hot/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import {
  PUBLIC_CONTENT_CACHE_HEADERS,
  respData,
  respErr,
} from '@/lib/resp';

/** 公开读取最新一条 AI Hot 资讯；未发布不返回。 */
async function GET() {
  try {
    const post = await getLatestAiHotPost();
    if (!post) {
      return respErr('NOT_FOUND', '暂无 AI Hot 资讯', {
        headers: PUBLIC_CONTENT_CACHE_HEADERS,
      });
    }
    return respData(post, { headers: PUBLIC_CONTENT_CACHE_HEADERS });
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/ai-hot-post')({
  server: { handlers: { GET } },
});
