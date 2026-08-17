/// <reference types="vite/client" />
import { useEffect, useState, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { createMiddleware, createServerFn } from '@tanstack/react-start';
import { ThemeProvider } from 'next-themes';

import { useSession } from '@/core/auth/client';
import { envConfigs } from '@/config';
import { authQueryScope, getQueryClient } from '@/lib/query-client';
import { getLocale, locales, localizeUrl } from '@/paraglide/runtime.js';
import { GoogleAnalytics } from '@/components/analytics/google-analytics';
import { Plausible } from '@/components/analytics/plausible';
import { CustomerService } from '@/components/customer-service';
import { GoogleOneTap } from '@/components/google-one-tap';
import { Toaster } from '@/components/ui/sonner';

import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/libre-baskerville/400.css';
import '@fontsource/libre-baskerville/700.css';
import '@fontsource/libre-baskerville/400-italic.css';
import '@/styles/globals.css';

// Analytics IDs live in the DB config (1h-cached service). Fetched via a
// server function so drizzle/db code never reaches the client bundle.
const getAnalyticsConfigs = createServerFn().handler(async () => {
  const { getAllConfigs } = await import('@/modules/config/service');
  const configs = await getAllConfigs();
  return {
    gaId: configs.google_analytics_id?.trim() || '',
    plausibleDomain: configs.plausible_domain?.trim() || '',
    plausibleSrc: configs.plausible_src?.trim() || '',
    crispWebsiteId:
      configs.crisp_enabled === 'true'
        ? configs.crisp_website_id?.trim() || ''
        : '',
    tawkPropertyId:
      configs.tawk_enabled === 'true'
        ? configs.tawk_property_id?.trim() || ''
        : '',
    tawkWidgetId:
      configs.tawk_enabled === 'true'
        ? configs.tawk_widget_id?.trim() || ''
        : '',
  };
});

// Resolve the initial session identity server-side so the root query scope is
// final from the very first render. Without this, useSession flips
// pending -> resolved after get-session returns, which changes the scope key
// and remounts the whole tree (animations replay, queries re-run).
const getInitialSessionUserId = createServerFn()
  .middleware([
    createMiddleware({ type: 'request' }).server(async ({ request, next }) => {
      return next({ context: { request } });
    }),
  ])
  .handler(async ({ context }) => {
    try {
      const { getSessionUserId } = await import('@/core/auth/session');
      return await getSessionUserId(context.request);
    } catch (error) {
      // 服务端 session 解析失败（如 DB 故障）时回退匿名身份而非整页 500；
      // 已登录用户随后由 useSession 解析时仍会翻转一次（与修复前一致）。
      console.error('[query-scope] 初始身份解析失败，回退 anonymous', error);
      return null;
    }
  });

export const Route = createRootRoute({
  loader: async () => {
    const [analytics, initialSessionUserId] = await Promise.all([
      getAnalyticsConfigs(),
      getInitialSessionUserId(),
    ]);
    return { analytics, initialSessionUserId };
  },
  head: () => {
    // head() runs on the SSR server AND again on the client during hydration.
    // On the client, app_url falls back to the localhost dev default when
    // VITE_APP_URL wasn't inlined into the client bundle at build — which would
    // emit a second, localhost set of hreflang links. Prefer the live origin
    // on the client so it always matches; the server uses the configured URL.
    const appUrl =
      (typeof window !== 'undefined' && window.location?.origin) ||
      envConfigs.app_url ||
      '';
    return {
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { title: envConfigs.app_name },
        { name: 'description', content: envConfigs.app_description },
      ],
      links: [
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        {
          rel: 'icon',
          href: '/favicon-32x32.png',
          type: 'image/png',
          sizes: '32x32',
        },
        {
          rel: 'icon',
          href: '/favicon-16x16.png',
          type: 'image/png',
          sizes: '16x16',
        },
        {
          rel: 'apple-touch-icon',
          href: '/apple-touch-icon.png',
          sizes: '180x180',
        },
        ...locales.map((loc) => ({
          rel: 'alternate',
          hrefLang: loc,
          href: localizeUrl(`${appUrl}/`, { locale: loc }).href,
        })),
      ],
    };
  },
  component: RootComponent,
  shellComponent: RootDocument,
  notFoundComponent: NotFound,
  errorComponent: RootError,
});

function RootComponent() {
  const { analytics, initialSessionUserId } = Route.useLoaderData();
  const { data: session, isPending: sessionPending } = useSession();
  // While useSession is still pending, trust the SSR-resolved identity so the
  // scope (and the QueryClient key) is final on the first render. Once the
  // session resolves, a genuine identity change still swaps the scope and
  // rebuilds the client as before.
  const userId = sessionPending
    ? initialSessionUserId
    : (session?.user?.id ?? null);
  const queryScope = authQueryScope(userId);

  return (
    <QueryClientProvider client={getQueryClient(queryScope)} key={queryScope}>
      <ThemeProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
      >
        <Outlet />
        <Toaster position="top-center" richColors />
        <HydratedIntegrations analytics={analytics} />
      </ThemeProvider>
      {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  );
}

type AnalyticsConfig = {
  gaId: string;
  plausibleDomain: string;
  plausibleSrc: string;
  crispWebsiteId: string;
  tawkPropertyId: string;
  tawkWidgetId: string;
};

function HydratedIntegrations({ analytics }: { analytics: AnalyticsConfig }) {
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => setHydrated(true), []);

  if (!hydrated) return null;

  return (
    <>
      <GoogleOneTap />
      {analytics.gaId ? (
        <GoogleAnalytics measurementId={analytics.gaId} />
      ) : null}
      {analytics.plausibleDomain ? (
        <Plausible
          domain={analytics.plausibleDomain}
          src={analytics.plausibleSrc || undefined}
        />
      ) : null}
      <CustomerService
        crispWebsiteId={analytics.crispWebsiteId || undefined}
        tawkPropertyId={analytics.tawkPropertyId || undefined}
        tawkWidgetId={analytics.tawkWidgetId || undefined}
      />
    </>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang={getLocale()} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="font-sans antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function NotFound() {
  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col items-center justify-center gap-4">
      <h1 className="text-6xl font-bold">404</h1>
      <p className="text-muted-foreground">Page not found</p>
      <a href="/" className="text-sm underline underline-offset-4">
        Back to home
      </a>
    </div>
  );
}

function RootError({ error, reset }: ErrorComponentProps) {
  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col items-center justify-center gap-4">
      <h1 className="text-4xl font-bold">Oops</h1>
      <p className="text-muted-foreground">
        Something went wrong. Please try again.
      </p>
      {import.meta.env.DEV && error instanceof Error && (
        <pre className="bg-muted mt-2 max-w-lg overflow-auto rounded p-4 text-xs">
          {error.message}
        </pre>
      )}
      <button
        type="button"
        onClick={reset}
        className="text-sm underline underline-offset-4"
      >
        Try again
      </button>
    </div>
  );
}
