const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isSafeMutationOrigin(request: Request, appUrl: string) {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true;

  const origin = request.headers.get('origin');
  if (!origin) return false;

  try {
    return new URL(origin).origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}

export function requireSafeMutationOrigin(request: Request, appUrl: string) {
  if (isSafeMutationOrigin(request, appUrl)) return;

  const error = new Error('请求来源校验失败') as Error & {
    code: string;
  };
  error.code = 'CSRF_ORIGIN_MISMATCH';
  throw error;
}
