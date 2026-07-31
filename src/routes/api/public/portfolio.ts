import { createFileRoute } from '@tanstack/react-router';

import { publicContentErrorResponse } from '@/modules/public-content/http';
import { parseCategory } from '@/modules/public-content/policy';
import { listPublicPortfolio } from '@/modules/portfolio/service';
import {
  parsePageParams,
  PUBLIC_CONTENT_CACHE_HEADERS,
  respPage,
} from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const url = new URL(request.url);
    const { page, pageSize } = parsePageParams(url.searchParams);
    const result = await listPublicPortfolio({
      page,
      pageSize,
      category: parseCategory(url.searchParams.get('category')),
    });
    return respPage(result.items, result.total, page, pageSize, {
      headers: PUBLIC_CONTENT_CACHE_HEADERS,
    });
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/portfolio')({
  server: { handlers: { GET } },
});
