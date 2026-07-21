import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BookOpen, History, LogOut, Menu, User, X } from 'lucide-react';

import { signOut, useSession } from '@/core/auth/client';
import { Link, usePathname, useRouter } from '@/core/i18n/navigation';
import {
  buildLearnerCallbackUrl,
  buildSignInHref,
} from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';

export function LearnerShell({ children }: { children: ReactNode }) {
  const { data: session, isPending } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const redirecting = useRef(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const firstMobileLinkRef = useRef<HTMLAnchorElement>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (isPending || session?.user || redirecting.current) return;
    redirecting.current = true;
    const callbackUrl = buildLearnerCallbackUrl(
      pathname,
      window.location.search,
      window.location.hash
    );
    router.push(buildSignInHref(callbackUrl));
  }, [isPending, pathname, router, session?.user]);

  useEffect(() => {
    if (!mobileOpen) return;
    firstMobileLinkRef.current?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMobileOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [mobileOpen]);

  if (isPending || !session?.user) {
    return (
      <div className="learner-page grid min-h-svh place-items-center bg-[#09060e] text-white">
        <div
          role="status"
          className="flex items-center gap-3 text-sm text-white/60"
        >
          <span className="size-2 animate-pulse rounded-full bg-[#f59e0b] motion-reduce:animate-none" />
          {m['learner.auth.checking']()}
        </div>
      </div>
    );
  }

  const nav = [
    { href: '/learn', label: m['learner.nav.my_learning'](), icon: BookOpen },
    { href: '/learn/access', label: m['learner.nav.access'](), icon: History },
    {
      href: '/settings/profile',
      label: m['learner.nav.profile'](),
      icon: User,
    },
  ] as const;

  const logout = async () => {
    await signOut();
    window.location.assign('/academy');
  };

  return (
    <div className="learner-page min-h-svh bg-[#09060e] font-[var(--font-landing)] text-[#d9d9eb]">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#09060e]/92 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-[min(100%-2rem,1320px)] items-center justify-between gap-4">
          <Link href="/learn" className="flex min-w-0 items-center gap-3">
            <img
              src="/logo.png"
              alt="浮光AIGC"
              className="h-10 w-28 object-contain object-left"
            />
            <span className="hidden border-l border-white/12 pl-3 text-sm font-semibold text-white/72 sm:inline">
              {m['learner.nav.learning_center']()}
            </span>
          </Link>
          <nav
            aria-label="学员导航"
            className="hidden items-center gap-1 md:flex"
          >
            {nav.map((item) => {
              const active =
                item.href === '/learn'
                  ? pathname === '/learn'
                  : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className="flex h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-white/58 transition hover:bg-white/6 hover:text-white aria-[current=page]:bg-white/9 aria-[current=page]:text-white"
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {item.label}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={logout}
              className="ml-2 flex size-10 items-center justify-center rounded-md text-white/58 hover:bg-white/6 hover:text-white"
              aria-label="退出登录"
              title="退出登录"
            >
              <LogOut aria-hidden="true" className="size-4" />
            </button>
          </nav>
          <button
            ref={menuButtonRef}
            type="button"
            className="flex size-10 items-center justify-center rounded-md border border-white/12 text-white md:hidden"
            aria-label={mobileOpen ? '关闭导航' : '打开导航'}
            aria-expanded={mobileOpen}
            aria-controls="learner-mobile-navigation"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? (
              <X className="size-5" />
            ) : (
              <Menu className="size-5" />
            )}
          </button>
        </div>
        {mobileOpen ? (
          <nav
            id="learner-mobile-navigation"
            aria-label="移动端学员导航"
            className="border-t border-white/8 px-4 py-3 md:hidden"
          >
            {nav.map((item, index) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  ref={index === 0 ? firstMobileLinkRef : undefined}
                  href={item.href}
                  className="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-white/72 hover:bg-white/6 hover:text-white"
                  onClick={() => setMobileOpen(false)}
                >
                  <Icon className="size-4" />
                  {item.label}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={logout}
              className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-sm text-white/72 hover:bg-white/6 hover:text-white"
            >
              <LogOut className="size-4" />
              {m['learner.nav.sign_out']()}
            </button>
          </nav>
        ) : null}
      </header>
      {children}
    </div>
  );
}
