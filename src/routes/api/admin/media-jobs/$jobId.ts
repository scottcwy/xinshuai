import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { mediaManagementErrorResponse } from '@/modules/media/http';
import { getAdminMediaJob } from '@/modules/media/management-service';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { jobId: string };
}) {
  try {
    const current = await requirePermission(request, 'media.read');
    return respData(await getAdminMediaJob(current.user.id, params.jobId));
  } catch (error) {
    return mediaManagementErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/media-jobs/$jobId')({
  server: { handlers: { GET } },
});
