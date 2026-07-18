import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { auditErrorResponse } from '@/modules/audit/http';
import { listAuditLogs, parseAuditFilters } from '@/modules/audit/service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'audit.read');
    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePageParams(searchParams);
    const result = await listAuditLogs({
      page,
      pageSize,
      filters: parseAuditFilters(searchParams),
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return auditErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/audit-logs')({
  server: {
    handlers: { GET },
  },
});
