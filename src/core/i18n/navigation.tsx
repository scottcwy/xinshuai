import type { ComponentProps, ComponentType, ReactNode } from 'react';
import {
  Link as RouterLink,
  useLocation,
  useRouter as useTanStackRouter,
  type NavigateOptions,
} from '@tanstack/react-router';

import { getLocale } from '@/paraglide/runtime.js';

// Locale-aware navigation. Locale prefixes are handled entirely by the
// router rewrite (Paraglide localizeUrl/deLocalizeUrl) — internal hrefs
// stay locale-free and get localized on output automatically.

export function useCurrentLocale(): string {
  return getLocale();
}

type LinkProps = Omit<ComponentProps<'a'>, 'href'> & {
  href: string;
  locale?: string; // kept for API compat; locale switching goes via setLocale()
  prefetch?: boolean | string;
  children?: ReactNode;
};

// The typed route tree cannot describe our hrefs: they are locale-free
// strings that only become real URLs after the Paraglide rewrite. The two
// untyped hops below are the module's only escape hatches — every exported
// API keeps complete `href: string` typings.
const UntypedRouterLink = RouterLink as unknown as ComponentType<
  Omit<ComponentProps<'a'>, 'href'> & { to: string; children?: ReactNode }
>;

const asNavigateOptions = (options: {
  to: string;
  search?: Record<string, string>;
  hash?: string;
  replace?: boolean;
}) => options as unknown as NavigateOptions;

export function Link({ href, locale, prefetch, ...rest }: LinkProps) {
  if (/^(https?:|mailto:|tel:|#)/.test(href)) {
    return <a href={href} {...rest} />;
  }
  return <UntypedRouterLink to={href} {...rest} />;
}

export function usePathname(): string {
  // Routes are matched against the de-localized tree, so pathname here is
  // already locale-free.
  return useLocation().pathname;
}

function toNavigateOptions(href: string) {
  const [pathPart, hash] = href.split('#');
  const [pathname, searchStr] = pathPart.split('?');
  return {
    to: pathname || '/',
    search: searchStr
      ? Object.fromEntries(new URLSearchParams(searchStr))
      : undefined,
    hash,
  };
}

export function useRouter() {
  const router = useTanStackRouter();
  return {
    // navigate() goes through the router rewrite so outgoing URLs are
    // localized — do not switch this back to history.push.
    push: (href: string) => {
      router.navigate(asNavigateOptions(toNavigateOptions(href)));
    },
    replace: (href: string) => {
      router.navigate(
        asNavigateOptions({ ...toNavigateOptions(href), replace: true })
      );
    },
    back: () => router.history.back(),
    forward: () => router.history.forward(),
    refresh: () => router.invalidate(),
    prefetch: (_href: string) => {},
  };
}
