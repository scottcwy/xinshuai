import { respErr } from '@/lib/resp';

export function submissionAuditContext(request: Request) {
  const forwardedFor = request.headers.get('x-forwarded-for');
  return {
    ip:
      request.headers.get('cf-connecting-ip') ||
      forwardedFor?.split(',')[0]?.trim() ||
      null,
    userAgent: request.headers.get('user-agent'),
  };
}

export function submissionErrorResponse(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}
