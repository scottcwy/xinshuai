import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  createTicket,
  listUserTickets,
  sanitizeAttachments,
  type TicketStatus,
} from '@/modules/tickets/service';
import { enforceMinIntervalRateLimit } from '@/lib/rate-limit';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respErrorFromUnknown, respPage } from '@/lib/resp';

const VALID_STATUSES: TicketStatus[] = ['open', 'replied', 'closed'];

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const pageSize = Math.min(
      100,
      Math.max(1, parseInt(searchParams.get('pageSize') || '20'))
    );
    const status = searchParams.get('status') as TicketStatus | null;
    const search = searchParams.get('keyword') || undefined;

    const { items, total } = await listUserTickets({
      userId: current.user.id,
      page,
      pageSize,
      status: status && VALID_STATUSES.includes(status) ? status : undefined,
      search,
    });
    return respPage(items, total);
  } catch (error) {
    console.error('list user tickets failed', error);
    return respErrorFromUnknown(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);

    // Prevent ticket spam: at most one creation per 30s per user
    const limited = enforceMinIntervalRateLimit(request, {
      intervalMs: 30_000,
      keyPrefix: 'ticket-create',
      extraKey: current.user.id,
    });
    if (limited) return limited;

    const body = await request.json().catch(() => ({}));
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!title || !content)
      return respErr('VALIDATION_ERROR', 'Title and content are required');
    if (title.length > 200)
      return respErr('VALIDATION_ERROR', 'Title is too long');
    if (content.length > 5000)
      return respErr('VALIDATION_ERROR', 'Content is too long');

    const attachments = sanitizeAttachments(body.attachments);
    if (attachments === null)
      return respErr('VALIDATION_ERROR', 'Invalid attachments');

    const row = await createTicket({
      userId: current.user.id,
      title,
      content,
      attachments,
    });
    return respData(row);
  } catch (error) {
    console.error('create user ticket failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/tickets')({
  server: {
    handlers: { GET, POST },
  },
});
