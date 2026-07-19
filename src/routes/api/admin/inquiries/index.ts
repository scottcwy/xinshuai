import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import {
  listAdminInquiries,
  parseInquiryFilters,
} from '@/modules/inquiries/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    await requirePermission(request, 'inquiries.read');
    const url = new URL(request.url);
    const { page, pageSize } = parsePageParams(url.searchParams);
    const result = await listAdminInquiries({
      page,
      pageSize,
      filters: parseInquiryFilters(url.searchParams),
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/inquiries/')({
  server: { handlers: { GET } },
});
