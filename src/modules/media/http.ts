import { respErr } from '@/lib/resp';

export function mediaManagementErrorResponse(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const init = code === 'MEDIA_STATE_CONFLICT' ? { status: 409 } : undefined;
  return respErr(code, undefined, init);
}
