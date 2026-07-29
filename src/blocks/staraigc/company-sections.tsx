import {
  ArrowUpRight,
  Clapperboard,
  GraduationCap,
  Workflow,
} from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import {
  usePublicPortfolio,
  type PublicHomeContent,
} from '@/lib/staraigc-public-content';
import { MediaFrame } from '@/components/staraigc/media-frame';

import { strengthMetrics } from './content';

const featuredCasePresentation = {
  商业影像: { icon: Clapperboard, tone: 'blue' },
  'AI 工作流': { icon: Workflow, tone: 'purple' },
  'AIGC 培训': { icon: GraduationCap, tone: 'green' },
} as const;

export function CompanyPositioning({
  content,
}: {
  content: PublicHomeContent['company'];
}) {
  return (
    <section
      className="staraigc-section bg-transparent"
      aria-labelledby="company-positioning-title"
    >
      <div className="staraigc-container grid gap-14 lg:grid-cols-[1.15fr_.85fr] lg:gap-24">
        <div>
          <p className="text-sm font-semibold text-[#a7a9ff]">
            {content.label}
          </p>
          <h2
            id="company-positioning-title"
            className="mt-6 max-w-4xl text-4xl leading-[1.14] font-semibold tracking-[-0.035em] text-balance text-white sm:text-5xl lg:text-[64px]"
          >
            {content.title}
          </h2>
          <p className="mt-8 max-w-[68ch] text-base leading-8 text-[#c6c6d8] sm:text-lg">
            {content.description}
          </p>
        </div>

        <ul className="grid gap-4">
          {content.principles.map((principle) => (
            <li
              key={principle.title}
              className="staraigc-glass grid gap-2 p-5 sm:grid-cols-[8rem_1fr] sm:p-6"
            >
              <span className="font-semibold text-white">
                {principle.title}
              </span>
              <span className="text-sm leading-7 text-[#b9b9cc]">
                {principle.description}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const businessPresentation = [
  { icon: Workflow, tone: 'indigo' },
  { icon: Clapperboard, tone: 'amber' },
  { icon: GraduationCap, tone: 'cyan' },
  { icon: Workflow, tone: 'emerald' },
] as const;

export function CoreBusinessSection({
  businesses,
  section,
}: {
  businesses: PublicHomeContent['businesses'];
  section: PublicHomeContent['businessesSection'];
}) {
  return (
    <section className="staraigc-section" aria-labelledby="core-business-title">
      <div className="staraigc-container">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <h2
            id="core-business-title"
            className="max-w-3xl text-4xl leading-[1.1] font-semibold tracking-[-0.035em] text-balance text-white sm:text-5xl lg:text-[64px]"
          >
            {section.title}
            <span className="mt-2 block text-[#a7a9ff]">{section.accent}</span>
          </h2>
          <p className="max-w-md text-base leading-8 text-[#b9b9cc]">
            {section.description}
          </p>
        </div>

        <div className="mt-14 grid gap-5 lg:grid-cols-12">
          {businesses.map((business, index) => {
            const presentation =
              businessPresentation[index % businessPresentation.length];
            const Icon = presentation.icon;
            const wide = index === 0 || index === 3;
            return (
              <article
                key={business.title}
                data-business-tone={presentation.tone}
                className={`staraigc-glass staraigc-business-card group flex min-h-[360px] flex-col p-7 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_28px_80px_rgba(0,0,0,0.28)] sm:p-9 ${
                  wide ? 'lg:col-span-7' : 'lg:col-span-5'
                }`}
              >
                <div className="staraigc-business-card__icon flex size-12 items-center justify-center rounded-xl">
                  <Icon
                    aria-hidden="true"
                    className="size-6"
                    strokeWidth={1.7}
                  />
                </div>
                <div className="mt-auto pt-14">
                  <h3 className="text-2xl font-semibold tracking-[-0.025em] text-white sm:text-3xl">
                    {business.title}
                  </h3>
                  <p className="mt-5 max-w-2xl text-[15px] leading-7 text-[#b9b9cc]">
                    {business.description}
                  </p>
                  <p className="mt-5 text-xs leading-6 font-semibold text-white/48">
                    {business.detail}
                  </p>
                  <Link
                    href={business.href}
                    className="mt-5 inline-flex min-h-11 items-center gap-2 py-2 text-sm font-semibold text-white transition-colors hover:text-[#a7a9ff]"
                  >
                    {business.actionLabel}
                    <ArrowUpRight aria-hidden="true" className="size-4" />
                  </Link>
                </div>
                <span
                  aria-hidden="true"
                  className="staraigc-business-card__pulse"
                />
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function StrengthSection() {
  if (strengthMetrics.length === 0) return null;

  return (
    <section className="bg-[#0c0913] py-16" aria-label="浮光AIGC实力数据">
      <div className="staraigc-container grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        {strengthMetrics.map((metric) => (
          <div key={metric.label}>
            <strong className="text-4xl font-semibold text-white">
              {metric.value}
            </strong>
            <p className="mt-3 text-sm text-[#b9b9cc]">{metric.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function FeaturedCasesSection({
  section,
}: {
  section: PublicHomeContent['featuredCases'];
}) {
  const portfolio = usePublicPortfolio();
  const featuredCases = portfolio.data?.slice(0, 3) || [];

  return (
    <section
      className="staraigc-section"
      aria-labelledby="featured-cases-title"
    >
      <div className="staraigc-container">
        <div className="flex flex-col gap-6 pb-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-[#a7a9ff]">
              {section.label}
            </p>
            <h2
              id="featured-cases-title"
              className="mt-5 text-4xl font-semibold tracking-[-0.035em] text-white sm:text-5xl"
            >
              {section.title}
            </h2>
          </div>
          <Link
            href="/portfolio"
            className="inline-flex items-center gap-2 text-sm font-semibold text-white hover:text-[#a7a9ff]"
          >
            {section.actionLabel}
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        {portfolio.isPending ? (
          <div className="staraigc-empty mt-8" role="status">
            <p>正在加载精选案例</p>
          </div>
        ) : portfolio.isError ? (
          <div className="staraigc-empty mt-8" role="alert">
            <h3>精选案例暂时无法加载</h3>
          </div>
        ) : featuredCases.length === 0 ? (
          <div className="staraigc-empty mt-8">
            <h3>案例正在整理中</h3>
          </div>
        ) : (
          <div className="staraigc-featured-cases-grid mt-8">
            {featuredCases.map((item) => {
              const presentation =
                featuredCasePresentation[
                  item.category as keyof typeof featuredCasePresentation
                ] || featuredCasePresentation['AI 工作流'];
              const Icon = presentation.icon;

              return (
                <Link
                  key={item.id}
                  href={`/portfolio/${item.id}`}
                  aria-label={`查看案例：${item.title}`}
                  data-case-tone={presentation.tone}
                  className="staraigc-featured-case staraigc-glass"
                >
                  <MediaFrame
                    media={{
                      src: item.coverImage?.url,
                      alt: `${item.title}项目封面`,
                      kind: item.coverImage ? 'image' : 'placeholder',
                      width: 1600,
                      height: 1000,
                    }}
                    className="staraigc-featured-case__media"
                  />
                  <div className="staraigc-featured-case__content">
                    <span
                      aria-hidden="true"
                      className="staraigc-featured-case__icon"
                    >
                      <Icon strokeWidth={1.7} />
                    </span>
                    <h3>{item.title}</h3>
                    <p className="staraigc-featured-case__meta">
                      为{item.client}完成的{item.classification}项目，交付于
                      {item.completedMonth}。
                    </p>
                    <span className="staraigc-featured-case__badge">
                      {item.category}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
