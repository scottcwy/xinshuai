import { createFileRoute } from '@tanstack/react-router';

import { siteContentErrorResponse } from '@/modules/site-content/http';
import { getPublicSiteContent } from '@/modules/site-content/service';
import { respData } from '@/lib/resp';

async function GET() {
  try {
    return respData(await getPublicSiteContent('home-content'));
  } catch (error) {
    return siteContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/home-content')({
  server: {
    handlers: { GET },
  },
});
