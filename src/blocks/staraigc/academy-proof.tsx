import { ArrowUpRight, Quote } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';

import { academyResources, outcomes, proofCards } from './content';

type SectionHeadingProps = {
  id: string;
  label: string;
  line: string;
  accent: string;
  description: string;
  centered?: boolean;
};

const outcomeAccentClasses = {
  blue: {
    card: 'hover:border-blue-400/55',
    icon: 'border-blue-400/20 bg-blue-400/10 text-blue-300',
    badge: 'border-blue-400/20 bg-blue-400/10 text-blue-300',
    glow: 'bg-[radial-gradient(circle_at_16%_10%,rgba(96,165,250,0.22),transparent_56%)]',
  },
  purple: {
    card: 'hover:border-violet-400/55',
    icon: 'border-violet-400/20 bg-violet-400/10 text-violet-300',
    badge: 'border-violet-400/20 bg-violet-400/10 text-violet-300',
    glow: 'bg-[radial-gradient(circle_at_16%_10%,rgba(167,139,250,0.22),transparent_56%)]',
  },
  green: {
    card: 'hover:border-emerald-400/55',
    icon: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
    badge: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
    glow: 'bg-[radial-gradient(circle_at_16%_10%,rgba(52,211,153,0.2),transparent_56%)]',
  },
  pink: {
    card: 'hover:border-pink-400/55',
    icon: 'border-pink-400/20 bg-pink-400/10 text-pink-300',
    badge: 'border-pink-400/20 bg-pink-400/10 text-pink-300',
    glow: 'bg-[radial-gradient(circle_at_16%_10%,rgba(244,114,182,0.2),transparent_56%)]',
  },
  amber: {
    card: 'hover:border-amber-400/55',
    icon: 'border-amber-400/20 bg-amber-400/10 text-amber-300',
    badge: 'border-amber-400/20 bg-amber-400/10 text-amber-300',
    glow: 'bg-[radial-gradient(circle_at_16%_10%,rgba(251,191,36,0.2),transparent_56%)]',
  },
  cyan: {
    card: 'hover:border-cyan-400/55',
    icon: 'border-cyan-400/20 bg-cyan-400/10 text-cyan-300',
    badge: 'border-cyan-400/20 bg-cyan-400/10 text-cyan-300',
    glow: 'bg-[radial-gradient(circle_at_16%_10%,rgba(34,211,238,0.2),transparent_56%)]',
  },
} as const;

function SectionHeading({
  id,
  label,
  line,
  accent,
  description,
  centered = false,
}: SectionHeadingProps) {
  return (
    <div
      className={
        centered ? 'mx-auto max-w-3xl text-center' : 'max-w-3xl text-left'
      }
    >
      <span className="staraigc-eyebrow">{label}</span>
      <h2 id={id} className="staraigc-section-title">
        <span className="block">{line}</span>
        <span className="staraigc-gradient-text">{accent}</span>
      </h2>
      <p className="staraigc-muted mt-5 text-base leading-8 sm:text-lg">
        {description}
      </p>
    </div>
  );
}

export function StarAcademyResources() {
  return (
    <section
      aria-labelledby="academy-resources-title"
      className="staraigc-section"
    >
      <div className="staraigc-container max-w-[1320px]">
        <SectionHeading
          id="academy-resources-title"
          label="AIGC 学习资源"
          line="从一个清晰的方法开始"
          accent="把创意练成可交付的能力"
          description="围绕指令、影像与视觉设计搭建系统课程，让每一次练习都向真实项目靠近。"
          centered
        />

        <div className="mt-16 flex items-end justify-between gap-6 border-b border-white/10 pb-5">
          <h3 className="text-xl font-semibold tracking-[-0.02em] text-white sm:text-2xl">
            课程与知识内容
          </h3>
          <Link
            href="/academy"
            className="group/link inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-white/55 transition-colors duration-300 hover:text-white"
          >
            浏览全部课程
            <ArrowUpRight
              aria-hidden="true"
              className="size-4 transition-transform duration-300 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5"
            />
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {academyResources.map((resource) => (
            <article
              key={resource.title}
              className="staraigc-glass group overflow-hidden hover:-translate-y-2 hover:border-white/20 hover:shadow-[0_28px_80px_rgba(0,0,0,0.3)]"
            >
              <div className="relative h-[260px] overflow-hidden rounded-t-2xl">
                <img
                  src={resource.image}
                  alt=""
                  className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-110"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#09060e]/70 via-transparent to-transparent"
                />
                <span className="absolute top-5 right-5 rounded-full border border-white/15 bg-black/25 px-3 py-1.5 text-xs font-semibold text-white/80 shadow-lg backdrop-blur-xl">
                  {resource.duration}
                </span>
              </div>

              <div className="p-8 sm:p-[34px]">
                <p className="text-[11px] font-bold tracking-[0.16em] text-[#a7a9ff] uppercase">
                  {resource.type}
                </p>
                <h3 className="mt-4 text-xl leading-[1.4] font-semibold tracking-[-0.025em] text-white sm:text-[22px]">
                  {resource.title}
                </h3>
                <p className="staraigc-muted mt-4 min-h-[56px] text-sm leading-7">
                  {resource.description}
                </p>
                <Link
                  href={resource.href}
                  aria-label={`了解${resource.title}`}
                  className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-white transition-colors duration-300 hover:text-[#a7a9ff]"
                >
                  了解课程
                  <ArrowUpRight
                    aria-hidden="true"
                    className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function StarOutcomes() {
  return (
    <section
      aria-labelledby="academy-outcomes-title"
      className="staraigc-section"
    >
      <div className="staraigc-container max-w-[1320px]">
        <SectionHeading
          id="academy-outcomes-title"
          label="学习成果"
          line="不止学会使用工具"
          accent="更要建立完整创作系统"
          description="把方法、流程与协作语言沉淀下来，让 AI 能力持续服务创作与业务。"
          centered
        />

        <div className="mt-14 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {outcomes.map((outcome) => {
            const Icon = outcome.icon;
            const accent = outcomeAccentClasses[outcome.accent];

            return (
              <article
                key={outcome.title}
                className={`staraigc-glass group relative overflow-hidden p-8 sm:p-10 ${accent.card}`}
              >
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100 ${accent.glow}`}
                />

                <div className="relative z-10">
                  <div
                    className={`flex size-16 items-center justify-center rounded-2xl border transition-transform duration-500 group-hover:rotate-12 ${accent.icon}`}
                  >
                    <Icon
                      aria-hidden="true"
                      className="size-7"
                      strokeWidth={1.8}
                    />
                  </div>

                  <span
                    className={`mt-8 inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${accent.badge}`}
                  >
                    {outcome.badge}
                  </span>
                  <h3 className="mt-5 text-2xl font-semibold tracking-[-0.03em] text-white">
                    {outcome.title}
                  </h3>
                  <p className="staraigc-muted mt-4 text-sm leading-7 sm:text-base">
                    {outcome.description}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function StarProof() {
  const [featuredCard, ...supportingCards] = proofCards;
  const FeaturedIcon = featuredCard.icon;

  return (
    <section aria-labelledby="academy-proof-title" className="staraigc-section">
      <div className="staraigc-container max-w-[1320px]">
        <SectionHeading
          id="academy-proof-title"
          label="适合谁学习"
          line="从个人表达走向团队协作"
          accent="每种目标都有对应路径"
          description="无论你正在构建个人作品、提升团队内容能力，还是推动企业工作流升级，都可以从真实目标出发。"
        />

        <div className="mt-14 grid gap-5 lg:grid-cols-12">
          <article className="staraigc-glass group relative min-h-[430px] overflow-hidden p-8 sm:p-10 lg:col-span-7 lg:min-h-[500px] lg:p-12">
            <div
              aria-hidden="true"
              className="absolute -top-28 -right-28 size-80 rounded-full bg-[#6366f1]/15 blur-[90px] transition-transform duration-700 group-hover:scale-125"
            />
            <div className="relative z-10 flex h-full flex-col">
              <div className="flex size-16 items-center justify-center rounded-full border border-[#a7a9ff]/25 bg-[#6366f1]/12 text-[#a7a9ff] shadow-[0_0_35px_rgba(99,102,241,0.16)]">
                <FeaturedIcon
                  aria-hidden="true"
                  className="size-7"
                  strokeWidth={1.7}
                />
              </div>
              <div className="mt-auto max-w-2xl pt-16">
                <p className="text-xs font-bold tracking-[0.16em] text-[#a7a9ff] uppercase">
                  {featuredCard.role}
                </p>
                <h3 className="mt-5 text-[30px] leading-[1.2] font-medium tracking-[-0.04em] text-white italic lg:text-[38px] xl:text-[40px]">
                  {featuredCard.title}
                </h3>
                <p className="staraigc-muted mt-6 max-w-xl text-base leading-8">
                  {featuredCard.description}
                </p>
              </div>
            </div>
            <Quote
              aria-hidden="true"
              className="absolute right-8 bottom-7 size-20 rotate-180 text-white/[0.055] sm:right-10 sm:bottom-9 sm:size-28"
              strokeWidth={1.2}
            />
          </article>

          <div className="grid gap-5 lg:col-span-5 lg:grid-rows-2">
            {supportingCards.map((card) => {
              const Icon = card.icon;

              return (
                <article
                  key={card.role}
                  className="staraigc-glass group relative overflow-hidden p-8 sm:p-10"
                >
                  <div
                    aria-hidden="true"
                    className="absolute -right-20 -bottom-24 size-56 rounded-full bg-[#2bb8ff]/10 opacity-0 blur-[70px] transition-opacity duration-500 group-hover:opacity-100"
                  />
                  <div className="relative z-10 flex h-full flex-col sm:flex-row sm:items-start sm:gap-7 lg:flex-col">
                    <div className="flex size-14 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white/80 transition-[border-color,color,transform] duration-500 group-hover:rotate-6 group-hover:border-[#a7a9ff]/45 group-hover:text-[#a7a9ff]">
                      <Icon
                        aria-hidden="true"
                        className="size-6"
                        strokeWidth={1.7}
                      />
                    </div>
                    <div className="mt-7 sm:mt-0 lg:mt-7">
                      <p className="text-[11px] font-bold tracking-[0.15em] text-[#a7a9ff] uppercase">
                        {card.role}
                      </p>
                      <h3 className="mt-3 text-xl leading-[1.4] font-semibold tracking-[-0.025em] text-white sm:text-2xl">
                        {card.title}
                      </h3>
                      <p className="staraigc-muted mt-4 text-sm leading-7">
                        {card.description}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
