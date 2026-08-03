import { createFileRoute } from '@tanstack/react-router';

import { publicContentErrorResponse } from '@/modules/public-content/http';
import { listPublicBrands } from '@/modules/brands/service';
import {
  parsePageParams,
  PUBLIC_CONTENT_CACHE_HEADERS,
  respPage,
} from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listPublicBrands({ page, pageSize });
    return respPage(result.items, result.total, page, pageSize, {
      headers: PUBLIC_CONTENT_CACHE_HEADERS,
    });
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/brands')({
  server: { handlers: { GET } },
});
