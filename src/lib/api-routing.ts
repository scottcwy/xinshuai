import { respErr } from './resp';

type ApiHandlerMap = Record<string, unknown>;

export function apiRouteErrorResponse(input: {
  method: string;
  handlers?: ApiHandlerMap;
}) {
  if (!input.handlers) return respErr('NOT_FOUND');

  const method = input.method.toUpperCase();
  const methods = Object.keys(input.handlers).map((value) =>
    value.toUpperCase()
  );
  const methodAllowed =
    methods.includes('ANY') ||
    methods.includes(method) ||
    (method === 'HEAD' && methods.includes('GET'));

  if (methodAllowed) return null;

  return respErr('METHOD_NOT_ALLOWED', {
    status: 405,
    headers: { Allow: methods.join(', ') },
  });
}

export type { ApiHandlerMap };
