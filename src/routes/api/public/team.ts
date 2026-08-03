import { createFileRoute } from '@tanstack/react-router';

import { publicContentErrorResponse } from '@/modules/public-content/http';
import { listPublicTeam } from '@/modules/team/service';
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
    const result = await listPublicTeam({ page, pageSize });
    return respPage(result.items, result.total, page, pageSize, {
      headers: PUBLIC_CONTENT_CACHE_HEADERS,
    });
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/team')({
  server: { handlers: { GET } },
});
