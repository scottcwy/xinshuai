import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { auditErrorResponse } from '@/modules/audit/http';
import {
  exportAuditLogsCsv,
  parseAuditFilters,
  requestAuditContext,
} from '@/modules/audit/service';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireAdminPermission(request, 'exports.read');
    const { searchParams } = new URL(request.url);
    const rawLimit = searchParams.get('limit');
    const limit = rawLimit === null ? undefined : Number(rawLimit);
    const csv = await exportAuditLogsCsv({
      actorId: current.user.id,
      filters: parseAuditFilters(searchParams),
      limit,
      auditContext: requestAuditContext(request),
    });
    return new Response(csv, {
      headers: {
        'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="audit-logs.csv"',
        'Content-Type': 'text/csv; charset=utf-8',
      },
    });
  } catch (error) {
    return auditErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/exports/audit-logs.csv')({
  server: {
    handlers: { GET },
  },
});
