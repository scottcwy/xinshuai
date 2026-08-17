import { QueryClient } from '@tanstack/react-query';

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

// Scope is derived purely from the current known identity. The root route
// supplies the SSR-resolved initial identity while useSession is pending, so a
// page load never renders under a temporary pending scope.
export function authQueryScope(userId: string | null | undefined) {
  return userId ? `user:${userId}` : 'anonymous';
}

// Fresh client per SSR request (never share cache across users);
// singleton in the browser so client-side navigation reuses the cache for the
// active authenticated user only.
let browserClient: QueryClient | undefined;
let browserScope: string | undefined;

export function getQueryClient(scope = 'anonymous') {
  if (typeof window === 'undefined') return makeQueryClient();
  if (!browserClient || browserScope !== scope) {
    browserClient?.clear();
    browserClient = makeQueryClient();
    browserScope = scope;
  }
  return browserClient;
}
