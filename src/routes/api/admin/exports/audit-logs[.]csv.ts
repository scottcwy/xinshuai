import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { auditErrorResponse } from '@/modules/audit/http';
import {
  exportAuditLogsCsv,
  parseAuditFilters,
  requestAuditContext,
} from '@/modules/audit/service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';
import { respErr } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireAdminPermission(request, 'exports.read');
    if (
      !(await enforceDbRateLimit({
        key: `audit-export:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: 10,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }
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
