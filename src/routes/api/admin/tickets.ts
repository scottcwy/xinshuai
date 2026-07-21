import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { listAllTickets, type TicketStatus } from '@/modules/tickets/service';
import { respErrorFromUnknown, respPage } from '@/lib/resp';

const VALID_STATUSES: TicketStatus[] = ['open', 'replied', 'closed'];

async function GET({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'tickets.read');

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const pageSize = Math.min(
      100,
      Math.max(1, parseInt(searchParams.get('pageSize') || '20'))
    );
    const status = searchParams.get('status') as TicketStatus | null;
    const search = searchParams.get('keyword') || undefined;

    const { items, total } = await listAllTickets({
      page,
      pageSize,
      status: status && VALID_STATUSES.includes(status) ? status : undefined,
      search,
    });
    return respPage(items, total);
  } catch (error) {
    console.error('list admin tickets failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/admin/tickets')({
  server: {
    handlers: { GET },
  },
});
