import handler from '@tanstack/react-start/server-entry';

import { apiRouteErrorResponse, type ApiHandlerMap } from './lib/api-routing';
import { writeRequestAccessLog } from './lib/request-log';
import { paraglideMiddleware } from './paraglide/server.js';
import { getRouter } from './router';

// On Cloudflare Workers, stash the binding env (D1, ASSETS, …) on globalThis
// so synchronous code paths (e.g. the db() singleton with DATABASE_PROVIDER=d1)
// can reach bindings without threading the request context through every call.
// The specifier is kept non-literal so bundlers leave the import to runtime;
// outside workerd the import rejects and we just move on.
const CF_WORKERS_MODULE = 'cloudflare:workers';
let cfEnvPromise: Promise<void> | null = null;
let apiRouter: ReturnType<typeof getRouter> | null = null;

function getApiRouter() {
  if (!apiRouter) apiRouter = getRouter();
  return apiRouter;
}

function getApiRouteHandlers(
  request: Request
): ApiHandlerMap | null | undefined {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return undefined;

  const router = getApiRouter();
  const { foundRoute, routeParams } = router.getMatchedRoutes(url.pathname);
  if (!foundRoute || routeParams['**'] !== undefined) return undefined;

  const handlers = foundRoute.options.server?.handlers;
  // A function-valued handler map is resolved by TanStack Start at request
  // time. Leave those routes to the framework rather than guessing methods.
  return typeof handlers === 'function'
    ? null
    : (handlers as ApiHandlerMap | undefined);
}

function getApiRequestError(request: Request) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return null;
  const handlers = getApiRouteHandlers(request);
  if (handlers === null) return null;
  return apiRouteErrorResponse({
    method: request.method,
    handlers,
  });
}

function ensureCloudflareEnv(): Promise<void> {
  if (!cfEnvPromise) {
    cfEnvPromise = import(/* @vite-ignore */ CF_WORKERS_MODULE)
      .then((mod) => {
        (globalThis as any).__CF_ENV__ = mod.env;
      })
      .catch(() => {
        // Not running on Cloudflare Workers — nothing to stash.
      });
  }
  return cfEnvPromise;
}

// Custom server entry — wraps every request in Paraglide's middleware so
// getLocale() resolves per-request (AsyncLocalStorage) during SSR.
export default {
  async fetch(req: Request): Promise<Response> {
    writeRequestAccessLog(req);
    await ensureCloudflareEnv();
    const apiError = getApiRequestError(req);
    if (apiError) return apiError;
    return paraglideMiddleware(req, () => handler.fetch(req));
  },
};
