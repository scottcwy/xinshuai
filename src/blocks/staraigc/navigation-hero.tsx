'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Menu, X } from 'lucide-react';

import { Link, usePathname } from '@/core/i18n/navigation';
import {
  usePublicSiteConfig,
  type PublicHomeContent,
} from '@/lib/staraigc-public-content';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import {
  headerMenuItems as fallbackMenuItems,
  navItems as fallbackNavItems,
} from './content';

const heroGlows = [
  {
    className: '-left-24 top-[12%] size-[28rem]',
    background:
      'radial-gradient(circle, rgba(245, 158, 11, 0.26) 0%, rgba(245, 158, 11, 0) 70%)',
    animation: 'staraigc-drift-one 16s ease-in-out infinite alternate',
  },
  {
    className: '-right-32 top-[8%] size-[32rem]',
    background:
      'radial-gradient(circle, rgba(99, 102, 241, 0.3) 0%, rgba(99, 102, 241, 0) 70%)',
    animation: 'staraigc-drift-two 20s ease-in-out infinite alternate',
  },
  {
    className: 'bottom-[4%] left-[8%] size-[24rem]',
    background:
      'radial-gradient(circle, rgba(43, 184, 255, 0.22) 0%, rgba(43, 184, 255, 0) 70%)',
    animation: 'staraigc-drift-three 18s ease-in-out infinite alternate',
  },
  {
    className: 'right-[12%] bottom-[8%] size-[20rem]',
    background:
      'radial-gradient(circle, rgba(239, 68, 68, 0.18) 0%, rgba(239, 68, 68, 0) 70%)',
    animation: 'staraigc-drift-one 14s ease-in-out infinite alternate-reverse',
  },
  {
    className: 'top-[30%] left-[42%] size-[18rem]',
    background:
      'radial-gradient(circle, rgba(250, 204, 21, 0.2) 0%, rgba(250, 204, 21, 0) 70%)',
    animation: 'staraigc-drift-two 10s ease-in-out infinite alternate-reverse',
  },
] as const;

export function StarNavigation() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const siteConfig = usePublicSiteConfig();
  // 配置未加载完成时先用静态内容兜底，避免导航闪烁。
  const navItems = siteConfig.data?.navItems ?? fallbackNavItems;
  const headerMenuItems = siteConfig.data?.headerMenuItems ?? fallbackMenuItems;

  const linkClassName = (active: boolean) =>
    `text-sm font-medium transition-colors duration-300 ${
      active ? 'text-white' : 'text-white/65 hover:text-white'
    }`;

  const closeMenus = () => {
    setMobileOpen(false);
  };

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  return (
    <header className="fixed inset-x-0 top-0 z-50 bg-[rgba(14,14,33,0.6)] backdrop-blur-[30px]">
      <div className="staraigc-container flex h-[72px] items-center justify-between gap-3">
        <Link
          href="/"
          aria-label={siteConfig.data?.brandName || '返回首页'}
          className="flex h-14 w-36 shrink-0 items-center justify-start min-[1200px]:h-16 min-[1200px]:w-44"
          onClick={closeMenus}
        >
          <img
            src={siteConfig.data?.logoImage?.url ?? '/logo.png'}
            alt=""
            width={1886}
            height={834}
            className="size-full object-contain object-left"
          />
        </Link>

        <nav
          aria-label="主导航"
          className="hidden items-center gap-8 min-[1200px]:flex"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={linkClassName(pathname === item.href)}
              onClick={closeMenus}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2 min-[1200px]:gap-3">
          <Link
            href="/sign-in"
            className="inline-flex h-10 items-center rounded-full border border-white/10 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10 max-[479px]:hidden min-[1200px]:h-11"
            onClick={closeMenus}
          >
            登录
          </Link>
          <Link
            href="/contact"
            className="staraigc-gradient-button staraigc-nav-consultation h-10 text-sm max-[479px]:hidden min-[1200px]:h-11"
          >
            业务咨询
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="打开快捷导航菜单"
              className="hidden size-11 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white transition-colors outline-none hover:bg-white/10 min-[1200px]:inline-flex"
            >
              <Menu aria-hidden="true" className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              sideOffset={10}
              className="min-w-52 rounded-lg bg-[#0e0b18] p-2 text-white shadow-[0_8px_8px_rgba(0,0,0,0.28)] ring-white/12"
            >
              {headerMenuItems.map((item) => (
                <DropdownMenuItem
                  key={item.href}
                  render={<Link href={item.href} />}
                  className="cursor-pointer justify-between rounded-md px-3 py-3 text-sm text-white/75 focus:bg-white/8 focus:text-white"
                >
                  {item.label}
                  <ArrowUpRight
                    aria-hidden="true"
                    className="size-4 text-white/40 transition-colors group-focus/dropdown-menu-item:text-white/80"
                  />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            aria-label={mobileOpen ? '关闭导航菜单' : '打开导航菜单'}
            aria-controls="staraigc-mobile-navigation"
            aria-expanded={mobileOpen}
            className="inline-flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white transition-colors hover:bg-white/10 min-[1200px]:hidden"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? (
              <X aria-hidden="true" className="size-5" />
            ) : (
              <Menu aria-hidden="true" className="size-5" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div
          id="staraigc-mobile-navigation"
          className="bg-[rgba(14,14,33,0.82)] px-4 py-3 backdrop-blur-[30px] min-[1200px]:hidden"
        >
          <nav
            aria-label="移动端导航"
            className="mx-auto flex max-w-[1320px] flex-col"
          >
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-3 ${linkClassName(pathname === item.href)}`}
                onClick={closeMenus}
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/sign-in"
              className={`px-3 py-3 ${linkClassName(false)}`}
              onClick={closeMenus}
            >
              登录
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}

export function StarHero({ content }: { content: PublicHomeContent['hero'] }) {
  return (
    <section className="relative flex min-h-screen w-full items-center overflow-hidden px-4 pt-[150px] pb-[72px] min-[1200px]:pt-[180px] min-[1200px]:pb-[100px] sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {heroGlows.map((glow) => (
          <span
            key={glow.background}
            className={`absolute rounded-full opacity-90 blur-[110px] ${glow.className}`}
            style={{ background: glow.background, animation: glow.animation }}
          />
        ))}
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col items-center text-center">
        <div className="mee-about-hero-support-reveal staraigc-glass inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white/75 sm:text-sm">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#f59e0b] opacity-70" />
            <span className="relative inline-flex size-2 rounded-full bg-[#f59e0b]" />
          </span>
          {content.eyebrow}
        </div>

        <h1
          aria-label={`${content.positioning}，${content.outline}`}
          className="mee-about-hero-title-reveal staraigc-hero-title mt-7 max-w-5xl leading-[1.04] font-bold tracking-normal text-white"
        >
          <span className="block">{content.title}</span>
          <span className="staraigc-hero-gradient block">{content.accent}</span>
          <span className="staraigc-hero-gradient mt-1 block font-medium italic">
            {content.outline}
          </span>
        </h1>

        <div className="mee-about-hero-support-reveal flex w-full flex-col items-center">
          <p className="staraigc-muted mt-7 max-w-2xl text-base leading-8 sm:text-lg">
            {content.description}
          </p>

          <div className="mt-9 flex flex-col items-center gap-3 sm:flex-row">
            <Link
              href={content.primaryAction.href}
              className="staraigc-gradient-button"
            >
              {content.primaryAction.label}
              <ArrowUpRight aria-hidden="true" className="size-5" />
            </Link>
            <Link
              href={content.secondaryAction.href}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/18 px-6 text-sm font-semibold text-white transition-colors hover:bg-white/8"
            >
              {content.secondaryAction.label}
            </Link>
          </div>

          <p className="mt-4 text-xs leading-6 text-white/40 sm:text-sm">
            {content.note}
          </p>

          {content.image ? (
            <div
              className="staraigc-hero-visual mt-10 w-full max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-white/5"
              style={{ aspectRatio: '16 / 9' }}
            >
              <img
                src={content.image.url}
                alt=""
                width={1280}
                height={800}
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
