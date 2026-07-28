import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { mediaManagementErrorResponse } from '@/modules/media/http';
import { parseAdminMediaJobFilters } from '@/modules/media/job-list-policy';
import { listAdminMediaJobs } from '@/modules/media/management-service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requirePermission(request, 'media.read');
    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePageParams(searchParams);
    const filters = parseAdminMediaJobFilters(searchParams);
    const result = await listAdminMediaJobs({
      userId: current.user.id,
      page,
      pageSize,
      ...filters,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return mediaManagementErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/media-jobs/')({
  server: { handlers: { GET } },
});
