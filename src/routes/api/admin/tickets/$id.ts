import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  addMessage,
  getTicketById,
  getTicketMessages,
  sanitizeAttachments,
  updateTicketStatus,
  type TicketStatus,
} from '@/modules/tickets/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respErrorFromUnknown, respOk } from '@/lib/resp';

const VALID_STATUSES: TicketStatus[] = ['open', 'replied', 'closed'];

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { id: string };
}) {
  try {
    await requireAdminPermission(request, 'tickets.read');
    const { id } = params;
    const ticket = await getTicketById(id);
    if (!ticket) return respErr('NOT_FOUND', '工单不存在');
    const messages = await getTicketMessages(id);
    return respData({ ticket, messages });
  } catch (error) {
    console.error('get admin ticket failed', error);
    return respErrorFromUnknown(error);
  }
}

// Admin reply — marks the ticket as replied
async function POST({
  request,
  params,
}: {
  request: Request;
  params: { id: string };
}) {
  try {
    const session = await requireAdminPermission(request, 'tickets.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const { id } = params;
    const ticket = await getTicketById(id);
    if (!ticket) return respErr('NOT_FOUND', '工单不存在');

    const body = await request.json().catch(() => ({}));
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) return respErr('VALIDATION_ERROR', '请填写内容');
    if (content.length > 5000)
      return respErr('VALIDATION_ERROR', '内容不能超过 5000 个字符');

    const attachments = sanitizeAttachments(body.attachments);
    if (attachments === null)
      return respErr('VALIDATION_ERROR', '附件格式无效');

    const message = await addMessage({
      ticketId: id,
      userId: session.user.id,
      role: 'admin',
      content,
      attachments,
    });
    return respData(message);
  } catch (error) {
    console.error('reply to admin ticket failed', error);
    return respErrorFromUnknown(error);
  }
}

// Admin updates ticket status (close / reopen)
async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { id: string };
}) {
  try {
    await requireAdminPermission(request, 'tickets.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const { id } = params;
    const ticket = await getTicketById(id);
    if (!ticket) return respErr('NOT_FOUND', '工单不存在');

    const body = await request.json().catch(() => ({}));
    const status = body.status as TicketStatus;
    if (!VALID_STATUSES.includes(status))
      return respErr('VALIDATION_ERROR', '状态值无效');

    await updateTicketStatus(id, status);
    return respOk();
  } catch (error) {
    console.error('update admin ticket failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/admin/tickets/$id')({
  server: {
    handlers: { GET, POST, PATCH },
  },
});
