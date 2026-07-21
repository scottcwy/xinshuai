import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  addMessage,
  getTicketById,
  getTicketMessages,
  sanitizeAttachments,
  updateTicketStatus,
} from '@/modules/tickets/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respErrorFromUnknown, respOk } from '@/lib/resp';

function ticketRouteError(code: string, message: string) {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

async function getOwnedTicket(request: Request, id: string) {
  const current = await requireActiveSessionUser(request);
  const row = await getTicketById(id);
  if (!row || row.userId !== current.user.id)
    throw ticketRouteError('NOT_FOUND', 'Ticket not found');
  return { current, ticket: row };
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { id: string };
}) {
  try {
    const { id } = params;
    const { ticket } = await getOwnedTicket(request, id);
    const messages = await getTicketMessages(id);
    return respData({ ticket, messages });
  } catch (error) {
    console.error('get user ticket failed', error);
    return respErrorFromUnknown(error);
  }
}

// User reply — re-opens the ticket for admin attention
async function POST({
  request,
  params,
}: {
  request: Request;
  params: { id: string };
}) {
  try {
    const { id } = params;
    const { current, ticket } = await getOwnedTicket(request, id);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    if (ticket.status === 'closed')
      return respErr('VERSION_CONFLICT', 'Ticket is closed');

    const body = await request.json().catch(() => ({}));
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) return respErr('VALIDATION_ERROR', 'Content is required');
    if (content.length > 5000)
      return respErr('VALIDATION_ERROR', 'Content is too long');

    const attachments = sanitizeAttachments(body.attachments);
    if (attachments === null)
      return respErr('VALIDATION_ERROR', 'Invalid attachments');

    const message = await addMessage({
      ticketId: id,
      userId: current.user.id,
      role: 'user',
      content,
      attachments,
    });
    return respData(message);
  } catch (error) {
    console.error('reply to user ticket failed', error);
    return respErrorFromUnknown(error);
  }
}

// User closes their own ticket
async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { id: string };
}) {
  try {
    const { id } = params;
    await getOwnedTicket(request, id);
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => ({}));
    if (body.status !== 'closed')
      return respErr('VALIDATION_ERROR', 'Invalid status');

    await updateTicketStatus(id, 'closed');
    return respOk();
  } catch (error) {
    console.error('close user ticket failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/tickets/$id')({
  server: {
    handlers: { GET, POST, PATCH },
  },
});
