import { createFileRoute } from '@tanstack/react-router';

import { getAuth } from '@/core/auth';
import { hasPermission } from '@/modules/rbac/service';
import {
  addMessage,
  getTicketById,
  getTicketMessages,
  sanitizeAttachments,
  updateTicketStatus,
  type TicketStatus,
} from '@/modules/tickets/service';
import { respData, respErr, respOk } from '@/lib/resp';

const VALID_STATUSES: TicketStatus[] = ['open', 'replied', 'closed'];

async function checkAdmin(request: Request) {
  const auth = getAuth();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) throw new Error('登录状态已失效');
  const isAdmin = await hasPermission(session.user.id, 'admin.*');
  if (!isAdmin) throw new Error('无权访问');
  return session;
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { id: string };
}) {
  try {
    await checkAdmin(request);
    const { id } = params;
    const ticket = await getTicketById(id);
    if (!ticket) return respErr('工单不存在');
    const messages = await getTicketMessages(id);
    return respData({ ticket, messages });
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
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
    const session = await checkAdmin(request);
    const { id } = params;
    const ticket = await getTicketById(id);
    if (!ticket) return respErr('工单不存在');

    const body = await request.json().catch(() => ({}));
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) return respErr('请填写内容');
    if (content.length > 5000) return respErr('内容不能超过 5000 个字符');

    const attachments = sanitizeAttachments(body.attachments);
    if (attachments === null) return respErr('附件格式无效');

    const message = await addMessage({
      ticketId: id,
      userId: session.user.id,
      role: 'admin',
      content,
      attachments,
    });
    return respData(message);
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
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
    await checkAdmin(request);
    const { id } = params;
    const ticket = await getTicketById(id);
    if (!ticket) return respErr('工单不存在');

    const body = await request.json().catch(() => ({}));
    const status = body.status as TicketStatus;
    if (!VALID_STATUSES.includes(status)) return respErr('状态值无效');

    await updateTicketStatus(id, status);
    return respOk();
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
  }
}

export const Route = createFileRoute('/api/admin/tickets/$id')({
  server: {
    handlers: { GET, POST, PATCH },
  },
});
