import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { siteContentErrorResponse } from '@/modules/site-content/http';
import { getSiteContentPreview } from '@/modules/site-content/service';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { key: string };
}) {
  try {
    await requirePermission(request, 'site-content.read');
    return respData(await getSiteContentPreview(params.key));
  } catch (error) {
    return siteContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/site-content/$key/preview')({
  server: {
    handlers: { GET },
  },
});
