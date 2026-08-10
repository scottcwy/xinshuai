import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Eye, History, LogOut, Menu, User, X } from 'lucide-react';

import { signOut, useSession } from '@/core/auth/client';
import { Link, usePathname, useRouter } from '@/core/i18n/navigation';
import {
  buildLearnerCallbackUrl,
  buildSignInHref,
} from '@/lib/learner-academy';
import { usePublicSiteConfig } from '@/lib/staraigc-public-content';
import { m } from '@/paraglide/messages.js';
import { useLearnerPreviewPermission } from '@/hooks/use-learner-preview';

export function LearnerShell({ children }: { children: ReactNode }) {
  const { data: session, isPending } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const redirecting = useRef(false);
  const { preview, isAdminPreview } = useLearnerPreviewPermission();
  const siteConfig = usePublicSiteConfig();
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
      <div className="learner-page grid min-h-svh place-items-center bg-[var(--learner-bg)] text-[var(--learner-ink)]">
        <div
          role="status"
          className="flex items-center gap-3 text-sm text-[var(--learner-muted)]"
        >
          <span className="size-2 animate-pulse rounded-full bg-[var(--learner-accent)] motion-reduce:animate-none" />
          {m['learner.auth.checking']()}
        </div>
      </div>
    );
  }

  const nav = [
    {
      href: preview ? '/learn?preview=1' : '/learn',
      label: m['learner.nav.my_learning'](),
      icon: BookOpen,
    },
    {
      href: preview ? '/learn/access?preview=1' : '/learn/access',
      label: m['learner.nav.access'](),
      icon: History,
    },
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
    <div className="learner-page min-h-svh bg-[var(--learner-bg)] font-[var(--font-landing)] text-[var(--learner-body)]">
      {isAdminPreview ? (
        <div className="border-b border-[var(--learner-warning-border)] bg-[var(--learner-warning-surface)] px-4 py-2">
          <div className="mx-auto flex w-[min(100%-2rem,1320px)] flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-[var(--learner-ink)]">
              <Eye
                aria-hidden="true"
                className="size-3.5 text-[var(--learner-accent)]"
              />
              管理员预览模式（只读）
            </span>
            <span className="hidden text-[var(--learner-muted)] sm:inline">
              仅展示本人可见内容，不发起任何写入请求。
            </span>
            <span className="flex items-center gap-3">
              <Link
                href="/learn"
                className="inline-flex min-h-8 items-center text-[var(--learner-body)] hover:text-[var(--learner-ink)]"
              >
                退出预览
              </Link>
              <Link
                href="/admin"
                className="inline-flex min-h-8 items-center rounded-md border border-[var(--learner-border)] px-3 font-semibold text-[var(--learner-ink)] hover:bg-[var(--learner-surface-raised)]"
              >
                返回后台
              </Link>
            </span>
          </div>
        </div>
      ) : null}
      <header className="learner-page__header sticky top-0 z-40 border-b">
        <div className="mx-auto flex h-16 w-[min(100%-2rem,1320px)] items-center justify-between gap-4">
          <Link
            href="/"
            className="learner-page__brand flex min-w-0 items-center gap-3"
          >
            <img
              src={siteConfig.data?.logoImage?.url ?? '/logo.png'}
              alt="浮光AIGC"
              className="h-10 w-28 object-contain object-left"
              loading="lazy"
              decoding="async"
            />
            <span className="hidden border-l border-[var(--learner-border)] pl-3 text-sm font-semibold text-[var(--learner-body)] sm:inline">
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
                  className="flex h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-[var(--learner-muted)] transition hover:bg-[var(--learner-state)] hover:text-[var(--learner-ink)] aria-[current=page]:bg-[var(--learner-nav-active)] aria-[current=page]:text-[var(--learner-ink)]"
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {item.label}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={logout}
              className="ml-2 flex size-10 items-center justify-center rounded-full text-[var(--learner-muted)] hover:bg-[var(--learner-state)] hover:text-[var(--learner-ink)]"
              aria-label="退出登录"
              title="退出登录"
            >
              <LogOut aria-hidden="true" className="size-4" />
            </button>
          </nav>
          <button
            ref={menuButtonRef}
            type="button"
            className="flex size-10 items-center justify-center rounded-md border border-[var(--learner-border)] text-[var(--learner-ink)] md:hidden"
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
            className="border-t border-[var(--learner-border-subtle)] bg-[var(--learner-header)] px-4 py-3 md:hidden"
          >
            {nav.map((item, index) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  ref={index === 0 ? firstMobileLinkRef : undefined}
                  href={item.href}
                  className="flex min-h-11 items-center gap-3 rounded-full px-3 text-sm text-[var(--learner-body)] hover:bg-[var(--learner-state)] hover:text-[var(--learner-ink)]"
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
              className="flex min-h-11 w-full items-center gap-3 rounded-full px-3 text-sm text-[var(--learner-body)] hover:bg-[var(--learner-state)] hover:text-[var(--learner-ink)]"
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
