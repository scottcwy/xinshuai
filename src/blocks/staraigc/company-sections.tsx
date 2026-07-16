import { ArrowUpRight, CheckCircle2 } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { portfolioCases } from '@/content/staraigc/portfolio';

import { companyContent, coreBusinesses, strengthMetrics } from './content';

const toneClasses = {
  indigo: 'bg-indigo-500/12 text-indigo-200',
  amber: 'bg-amber-500/12 text-amber-200',
  cyan: 'bg-cyan-500/12 text-cyan-200',
  emerald: 'bg-emerald-500/12 text-emerald-200',
} as const;

export function CompanyPositioning() {
  return (
    <section
      className="staraigc-section border-y border-white/8 bg-transparent"
      aria-labelledby="company-positioning-title"
    >
      <div className="staraigc-container grid gap-14 lg:grid-cols-[1.15fr_.85fr] lg:gap-24">
        <div>
          <p className="text-sm font-semibold text-[#a7a9ff]">
            {companyContent.label}
          </p>
          <h2
            id="company-positioning-title"
            className="mt-6 max-w-4xl text-4xl leading-[1.14] font-semibold tracking-[-0.035em] text-balance text-white sm:text-5xl lg:text-[64px]"
          >
            {companyContent.title}
          </h2>
          <p className="mt-8 max-w-[68ch] text-base leading-8 text-[#c6c6d8] sm:text-lg">
            {companyContent.description}
          </p>
        </div>

        <ul className="divide-y divide-white/10 border-t border-white/10">
          {companyContent.principles.map((principle) => (
            <li
              key={principle.title}
              className="grid gap-2 py-6 sm:grid-cols-[8rem_1fr]"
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

export function CoreBusinessSection() {
  return (
    <section className="staraigc-section" aria-labelledby="core-business-title">
      <div className="staraigc-container">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <h2
            id="core-business-title"
            className="max-w-3xl text-4xl leading-[1.1] font-semibold tracking-[-0.035em] text-balance text-white sm:text-5xl lg:text-[64px]"
          >
            四项核心业务，指向同一个结果：
            <span className="mt-2 block text-[#a7a9ff]">AI 真正进入交付。</span>
          </h2>
          <p className="max-w-md text-base leading-8 text-[#b9b9cc]">
            从系统、影像到组织能力与知识体系，浮光AIGC以一致的专业标准推进实施。
          </p>
        </div>

        <div className="mt-14 grid gap-5 lg:grid-cols-12">
          {coreBusinesses.map((business, index) => {
            const Icon = business.icon;
            const wide = index === 0 || index === 3;
            return (
              <article
                key={business.title}
                className={`staraigc-glass group flex min-h-[360px] flex-col p-7 hover:border-white/25 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_28px_80px_rgba(0,0,0,0.28)] sm:p-9 ${
                  wide ? 'lg:col-span-7' : 'lg:col-span-5'
                }`}
              >
                <div
                  className={`flex size-12 items-center justify-center rounded-xl ${toneClasses[business.tone]}`}
                >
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
                    className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-white transition-colors hover:text-[#a7a9ff]"
                  >
                    {business.action}
                    <ArrowUpRight aria-hidden="true" className="size-4" />
                  </Link>
                </div>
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
    <section
      className="border-y border-white/10 bg-[#0c0913] py-16"
      aria-label="浮光AIGC实力数据"
    >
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

export function FeaturedCasesSection() {
  const featuredCases = portfolioCases.slice(0, 3);

  return (
    <section
      className="staraigc-section"
      aria-labelledby="featured-cases-title"
    >
      <div className="staraigc-container">
        <div className="flex flex-col gap-6 border-b border-white/10 pb-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-[#a7a9ff]">真实交付</p>
            <h2
              id="featured-cases-title"
              className="mt-5 text-4xl font-semibold tracking-[-0.035em] text-white sm:text-5xl"
            >
              用案例证明落地。
            </h2>
          </div>
          <Link
            href="/portfolio"
            className="inline-flex items-center gap-2 text-sm font-semibold text-white hover:text-[#a7a9ff]"
          >
            查看全部案例
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        <div className="mt-8 grid gap-4">
          {featuredCases.map((item) => (
            <Link
              key={item.id}
              href={`/portfolio/${item.id}`}
              className="staraigc-glass group grid gap-5 p-6 hover:border-white/25 sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:px-8 sm:py-9"
            >
              <span className="text-sm font-semibold text-[#a7a9ff]">
                {item.category}
              </span>
              <span>
                <strong className="block text-xl leading-8 font-semibold text-white sm:text-2xl">
                  {item.title}
                </strong>
                <span className="mt-2 flex items-center gap-2 text-sm text-[#b9b9cc]">
                  <CheckCircle2 aria-hidden="true" className="size-4" />
                  {item.client} · {item.completedAt}
                </span>
              </span>
              <ArrowUpRight
                aria-hidden="true"
                className="size-5 text-white/45 transition group-hover:translate-x-1 group-hover:-translate-y-1 group-hover:text-white"
              />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
