import { createFileRoute, Outlet } from '@tanstack/react-router';

import { Link, usePathname } from '@/core/i18n/navigation';
import { m } from '@/paraglide/messages.js';
import { LearnerShell } from '@/components/learner/learner-shell';

export const Route = createFileRoute('/settings')({
  component: SettingsLayout,
});

const SECTIONS = [
  { href: '/settings/profile', labelKey: 'settings.nav.profile' },
  { href: '/settings/tickets', labelKey: 'settings.nav.tickets' },
] as const;

function SettingsLayout() {
  const pathname = usePathname();

  return (
    <LearnerShell>
      <main className="mx-auto w-[min(100%-2rem,1000px)] py-10 sm:py-14">
        <nav
          aria-label="个人中心分区"
          className="flex gap-1 overflow-x-auto border-b border-white/10"
        >
          {SECTIONS.map((section) => {
            const active = pathname.startsWith(section.href);
            return (
              <Link
                key={section.href}
                href={section.href}
                aria-current={active ? 'page' : undefined}
                className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[#f59e0b] text-white'
                    : 'border-transparent text-white/52 hover:text-white'
                }`}
              >
                {m[section.labelKey]()}
              </Link>
            );
          })}
        </nav>
        <Outlet />
      </main>
    </LearnerShell>
  );
}
