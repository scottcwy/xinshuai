import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { alertErrorResponse } from '@/modules/alerts/http';
import { listSystemAlerts, parseAlertFilters } from '@/modules/alerts/service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'alerts.read');
    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePageParams(searchParams);
    const result = await listSystemAlerts({
      page,
      pageSize,
      filters: parseAlertFilters(searchParams),
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return alertErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/alerts')({
  server: {
    handlers: { GET },
  },
});
