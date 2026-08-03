import { createFileRoute } from '@tanstack/react-router';

import { siteContentErrorResponse } from '@/modules/site-content/http';
import { getPublicSiteContent } from '@/modules/site-content/service';
import { PUBLIC_CONTENT_CACHE_HEADERS, respData } from '@/lib/resp';

async function GET() {
  try {
    return respData(await getPublicSiteContent('home-content'), {
      headers: PUBLIC_CONTENT_CACHE_HEADERS,
    });
  } catch (error) {
    return siteContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/home-content')({
  server: {
    handlers: { GET },
  },
});
