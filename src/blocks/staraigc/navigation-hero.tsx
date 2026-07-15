'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, Mail, Menu, X } from 'lucide-react';

import { Link, usePathname } from '@/core/i18n/navigation';
import { OrbBackground } from '@/components/visuals/orb-background';
import { siteContent } from '@/content/staraigc/site';

import {
  aboutNavItems,
  ecosystemTools,
  heroContent,
  navItems,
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
  const [desktopAboutOpen, setDesktopAboutOpen] = useState(false);
  const [mobileAboutOpen, setMobileAboutOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const sideButtonRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  const aboutActive = aboutNavItems.some((item) => pathname === item.href);
  const primaryNavItems = [
    navItems[0],
    { label: '关于', href: '/about', children: aboutNavItems },
    navItems[2],
    navItems[3],
    navItems[4],
  ] as const;

  const linkClassName = (active: boolean) =>
    `text-sm font-medium transition-colors duration-300 ${
      active ? 'text-white' : 'text-white/65 hover:text-white'
    }`;

  const closeMenus = () => {
    setMobileOpen(false);
    setMobileAboutOpen(false);
    setDesktopAboutOpen(false);
    setSideOpen(false);
  };

  useEffect(() => {
    if (!mobileOpen && !sideOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenus();
        sideButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen, sideOpen]);

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-[rgba(14,14,33,0.6)] backdrop-blur-[30px]">
      <div className="staraigc-container flex h-[72px] items-center justify-between gap-3">
        <Link
          href="/"
          aria-label={navItems[0].label}
          className="flex min-w-0 shrink items-center"
          onClick={closeMenus}
        >
          <img
            src="/staraigc-logo.png"
            alt=""
            className="h-7 w-auto max-w-24 object-contain min-[380px]:h-8 min-[1200px]:h-10 min-[1200px]:max-w-[190px]"
          />
        </Link>

        <nav
          aria-label="主导航"
          className="hidden items-center gap-8 min-[1200px]:flex"
        >
          {primaryNavItems.map((item) =>
            'children' in item ? (
              <div
                key={item.label}
                className="relative"
                onMouseEnter={() => setDesktopAboutOpen(true)}
                onMouseLeave={() => setDesktopAboutOpen(false)}
              >
                <button
                  type="button"
                  aria-expanded={desktopAboutOpen}
                  aria-controls="staraigc-about-desktop-menu"
                  className={`inline-flex items-center gap-1 ${linkClassName(aboutActive)}`}
                  onClick={() => setDesktopAboutOpen((open) => !open)}
                >
                  {item.label}
                  <ChevronDown
                    aria-hidden="true"
                    className={`size-4 transition-transform duration-300 ${
                      desktopAboutOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <div
                  id="staraigc-about-desktop-menu"
                  className={`staraigc-glass absolute top-full left-1/2 mt-4 min-w-40 -translate-x-1/2 p-2 transition-all duration-200 ${
                    desktopAboutOpen
                      ? 'pointer-events-auto translate-y-0 opacity-100'
                      : 'pointer-events-none -translate-y-2 opacity-0'
                  }`}
                >
                  {item.children.map((child) => (
                    <Link
                      key={child.href}
                      href={child.href}
                      className={`block rounded-xl px-4 py-3 text-sm transition ${
                        pathname === child.href
                          ? 'bg-white/10 text-white'
                          : 'text-white/70 hover:bg-white/5 hover:text-white'
                      }`}
                      onClick={() => setDesktopAboutOpen(false)}
                    >
                      {child.label}
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <Link
                key={item.href}
                href={item.href}
                className={linkClassName(pathname === item.href)}
                onClick={() => setDesktopAboutOpen(false)}
              >
                {item.label}
              </Link>
            )
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-2 min-[1200px]:gap-3">
          <Link
            href="/contact"
            className="inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white px-4 text-sm font-bold text-[#0e0e21] transition-transform duration-300 hover:-translate-y-0.5 min-[1200px]:h-11 min-[1200px]:px-6"
          >
            咨询课程
          </Link>
          <button
            ref={sideButtonRef}
            type="button"
            aria-label="打开品牌信息侧边菜单"
            aria-controls="staraigc-side-panel"
            aria-expanded={sideOpen}
            className="hidden size-11 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white hover:bg-white/10 min-[1200px]:inline-flex"
            onClick={() => setSideOpen(true)}
          >
            <Menu aria-hidden="true" className="size-5" />
          </button>
          <button
            type="button"
            aria-label={mobileOpen ? '关闭导航菜单' : '打开导航菜单'}
            aria-controls="staraigc-mobile-navigation"
            aria-expanded={mobileOpen}
            className="inline-flex size-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white transition-colors hover:bg-white/10 min-[1200px]:hidden"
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
          className="border-t border-white/10 bg-[rgba(14,14,33,0.82)] px-4 py-3 backdrop-blur-[30px] min-[1200px]:hidden"
        >
          <nav
            aria-label="移动端导航"
            className="mx-auto flex max-w-[1320px] flex-col"
          >
            {primaryNavItems.map((item) =>
              'children' in item ? (
                <div
                  key={item.label}
                  className="border-b border-white/[0.06] last:border-0"
                >
                  <button
                    type="button"
                    aria-expanded={mobileAboutOpen}
                    aria-controls="staraigc-mobile-about-menu"
                    className={`flex w-full items-center justify-between px-3 py-3 text-left ${linkClassName(aboutActive)}`}
                    onClick={() => setMobileAboutOpen((open) => !open)}
                  >
                    {item.label}
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 transition-transform duration-300 ${
                        mobileAboutOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {mobileAboutOpen ? (
                    <div
                      id="staraigc-mobile-about-menu"
                      className="space-y-1 px-3 pb-3"
                    >
                      {item.children.map((child) => (
                        <Link
                          key={child.href}
                          href={child.href}
                          className={`block rounded-xl px-4 py-3 text-sm transition ${
                            pathname === child.href
                              ? 'bg-white/10 text-white'
                              : 'text-white/70 hover:bg-white/5 hover:text-white'
                          }`}
                          onClick={closeMenus}
                        >
                          {child.label}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`border-b border-white/[0.06] px-3 py-3 last:border-0 ${linkClassName(
                    pathname === item.href
                  )}`}
                  onClick={closeMenus}
                >
                  {item.label}
                </Link>
              )
            )}
          </nav>
        </div>
      )}
      {sideOpen ? (
        <div
          className="staraigc-side-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeMenus();
          }}
        >
          <aside
            id="staraigc-side-panel"
            role="dialog"
            aria-modal="true"
            aria-label="品牌信息"
          >
            <button
              type="button"
              aria-label="关闭品牌信息侧边菜单"
              onClick={() => {
                setSideOpen(false);
                sideButtonRef.current?.focus();
              }}
            >
              <X />
            </button>
            <img src="/staraigc-logo.png" alt="星枢 AI" />
            <p>{siteContent.sidePanelCopy}</p>
            <div>
              <Link href="/about" onClick={closeMenus}>
                了解我们
                <ArrowUpRight />
              </Link>
              <Link href="/portfolio" onClick={closeMenus}>
                案例中心
                <ArrowUpRight />
              </Link>
              <Link href="/team" onClick={closeMenus}>
                团队
                <ArrowUpRight />
              </Link>
            </div>
            <a href={`mailto:${siteContent.email}`}>
              <Mail />
              {siteContent.email}
            </a>
          </aside>
        </div>
      ) : null}
    </header>
  );
}

export function StarHero() {
  return (
    <section className="relative flex min-h-screen w-full items-center overflow-hidden px-4 pt-[150px] pb-[72px] min-[1200px]:pt-[180px] min-[1200px]:pb-[100px] sm:px-6">
      <OrbBackground position="absolute" />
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
        <div className="staraigc-glass inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white/75 sm:text-sm">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#f59e0b] opacity-70" />
            <span className="relative inline-flex size-2 rounded-full bg-[#f59e0b]" />
          </span>
          {heroContent.eyebrow}
        </div>

        <h1
          aria-label={`${heroContent.positioning}，${heroContent.outline}`}
          className="staraigc-hero-title mt-7 max-w-5xl leading-[1.04] font-bold tracking-normal text-white"
        >
          <span className="block">{heroContent.title}</span>
          <span className="staraigc-gradient-text">{heroContent.accent}</span>
          <span
            className="mt-1 block font-medium text-transparent italic"
            style={{ WebkitTextStroke: '1.5px rgba(255, 255, 255, 0.4)' }}
          >
            {heroContent.outline}
          </span>
        </h1>

        <p className="staraigc-muted mt-7 max-w-2xl text-base leading-8 sm:text-lg">
          {heroContent.description}
        </p>

        <Link
          href={heroContent.primaryAction.href}
          className="staraigc-gradient-button mt-9"
        >
          {heroContent.primaryAction.label}
          <ArrowUpRight aria-hidden="true" className="size-5" />
        </Link>

        <p className="mt-4 text-xs leading-6 text-white/40 sm:text-sm">
          {heroContent.note}
        </p>
      </div>
    </section>
  );
}

export function StarEcosystemMarquee() {
  return (
    <section className="group overflow-hidden border-y border-white/10 py-10 sm:py-12">
      <div
        className="flex w-max group-hover:[animation-play-state:paused]"
        style={{ animation: 'staraigc-marquee 24s linear infinite' }}
      >
        {[0, 1].map((copyIndex) => (
          <div
            key={copyIndex}
            aria-hidden={copyIndex === 1}
            className="flex shrink-0 items-center gap-12 pr-12 sm:gap-20 sm:pr-20"
          >
            {ecosystemTools.map((tool) => (
              <span
                key={`${copyIndex}-${tool}`}
                className="text-lg font-bold tracking-normal whitespace-nowrap text-white/30 uppercase transition-[color,transform] duration-300 hover:scale-110 hover:text-white sm:text-xl"
              >
                {tool}
              </span>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
