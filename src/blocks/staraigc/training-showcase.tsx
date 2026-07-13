import { useState } from 'react';
import { ArrowUpRight, BarChart3, Check } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';

import { courseFamilies, learningPaths } from './content';

const courseAccentClasses = {
  purple: {
    card: 'hover:border-indigo-400/50 hover:bg-indigo-500/10 hover:shadow-[0_24px_80px_rgba(99,102,241,0.16)]',
    icon: 'border-indigo-400/30 bg-indigo-500/15 text-indigo-300',
    pill: 'border-indigo-400/20 bg-indigo-500/10 text-indigo-200',
    circle: 'bg-indigo-500/15 text-indigo-400/50',
  },
  amber: {
    card: 'hover:border-amber-400/50 hover:bg-amber-500/10 hover:shadow-[0_24px_80px_rgba(245,158,11,0.14)]',
    icon: 'border-amber-400/30 bg-amber-500/15 text-amber-300',
    pill: 'border-amber-400/20 bg-amber-500/10 text-amber-200',
    circle: 'bg-amber-500/15 text-amber-400/50',
  },
  cyan: {
    card: 'hover:border-cyan-400/50 hover:bg-cyan-500/10 hover:shadow-[0_24px_80px_rgba(43,184,255,0.14)]',
    icon: 'border-cyan-400/30 bg-cyan-500/15 text-cyan-300',
    pill: 'border-cyan-400/20 bg-cyan-500/10 text-cyan-200',
    circle: 'bg-cyan-500/15 text-cyan-400/50',
  },
  green: {
    card: 'hover:border-emerald-400/50 hover:bg-emerald-500/10 hover:shadow-[0_24px_80px_rgba(26,151,111,0.14)]',
    icon: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300',
    pill: 'border-emerald-400/20 bg-emerald-500/10 text-emerald-200',
    circle: 'bg-emerald-500/15 text-emerald-400/50',
  },
} as const;

const courseGridClasses = [
  'min-[992px]:col-span-8',
  'min-[992px]:col-span-4',
  'min-[992px]:col-span-4',
  'min-[992px]:col-span-8',
] as const;

type LearningPathId = (typeof learningPaths)[number]['id'];

export function StarCourseFamilies() {
  return (
    <section
      className="staraigc-section"
      aria-labelledby="course-families-title"
    >
      <div className="staraigc-container">
        <header className="mx-auto mb-12 max-w-3xl text-center md:mb-16">
          <span className="staraigc-eyebrow">核心课程体系</span>
          <h2 id="course-families-title" className="staraigc-section-title">
            从关键能力开始，
            <span className="staraigc-gradient-text">建立完整创作链路</span>
          </h2>
        </header>

        <div className="grid grid-cols-1 gap-5 min-[992px]:grid-cols-12 min-[992px]:gap-6 md:grid-cols-2">
          {courseFamilies.map((family, index) => {
            const Icon = family.icon;
            const accent = courseAccentClasses[family.accent];
            const isFeatured = 'featured' in family && family.featured;
            const showDirectAction = !isFeatured && index === 1;

            return (
              <article
                key={family.title}
                className={`staraigc-glass group relative flex overflow-hidden p-7 hover:-translate-y-2 md:p-10 ${
                  isFeatured
                    ? 'min-[992px]:min-h-[360px]'
                    : 'min-[992px]:min-h-[320px]'
                } ${courseGridClasses[index]} ${accent.card}`}
              >
                <div className="relative z-10 flex w-full flex-col items-start">
                  <div
                    className={`flex size-16 items-center justify-center rounded-2xl border transition-transform duration-500 group-hover:-rotate-[10deg] ${accent.icon}`}
                  >
                    <Icon
                      className="size-7"
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                  </div>

                  <div className="mt-8 max-w-2xl">
                    <h3 className="text-2xl font-semibold text-white md:text-[28px]">
                      {family.title}
                    </h3>
                    <p className="staraigc-muted mt-4 max-w-xl text-[15px] leading-7">
                      {family.description}
                    </p>
                  </div>

                  <div className="mt-auto flex flex-wrap gap-2 pt-8">
                    {family.features.map((feature) => (
                      <span
                        key={feature}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium ${accent.pill}`}
                      >
                        {feature}
                      </span>
                    ))}
                  </div>

                  {showDirectAction ? (
                    <Link
                      href="/academy"
                      className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-white transition-colors hover:text-amber-200"
                    >
                      进入 AIGC 学院
                      <ArrowUpRight className="size-4" aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>

                <span
                  className={`staraigc-pulse-circle pointer-events-none absolute -right-5 -bottom-5 size-[120px] rounded-full ${accent.circle}`}
                  aria-hidden="true"
                />
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function StarLearningPaths() {
  const [activePathId, setActivePathId] = useState<LearningPathId>(
    learningPaths[0].id
  );
  const activePath =
    learningPaths.find((path) => path.id === activePathId) ?? learningPaths[0];

  return (
    <section
      className="staraigc-section"
      aria-labelledby="learning-paths-title"
    >
      <div className="staraigc-container">
        <header className="mb-12 max-w-3xl md:mb-16">
          <span className="staraigc-eyebrow">学习路径</span>
          <h2 id="learning-paths-title" className="staraigc-section-title">
            找到适合你的节奏，
            <span className="staraigc-gradient-text">把能力带进真实场景</span>
          </h2>
        </header>

        <div className="grid grid-cols-1 gap-6 min-[992px]:grid-cols-12 min-[992px]:gap-8">
          <div
            className="flex flex-col gap-3 min-[992px]:col-span-5"
            role="tablist"
            aria-label="学习路径选择"
          >
            {learningPaths.map((path) => {
              const isActive = path.id === activePath.id;

              return (
                <button
                  key={path.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`learning-path-panel-${path.id}`}
                  id={`learning-path-tab-${path.id}`}
                  onClick={() => setActivePathId(path.id)}
                  className={`group flex min-h-[112px] w-full items-center gap-4 rounded-2xl border p-5 text-left backdrop-blur-[35px] transition-all duration-300 md:p-6 ${
                    isActive
                      ? 'border-indigo-400/45 bg-indigo-500/10 shadow-[0_18px_60px_rgba(99,102,241,0.18)]'
                      : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/[0.08]'
                  }`}
                >
                  <span
                    className={`flex size-12 shrink-0 items-center justify-center rounded-xl border text-2xl transition-transform duration-300 group-hover:scale-105 ${
                      isActive
                        ? 'border-indigo-400/35 bg-indigo-500/15'
                        : 'border-white/10 bg-white/5'
                    }`}
                    aria-hidden="true"
                  >
                    {path.emoji}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-lg font-semibold text-white">
                      {path.title}
                    </span>
                    <span className="staraigc-muted mt-1 block text-sm leading-6">
                      {path.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="staraigc-glass p-7 min-[992px]:col-span-7 md:p-10">
            <div
              key={activePath.id}
              id={`learning-path-panel-${activePath.id}`}
              role="tabpanel"
              aria-labelledby={`learning-path-tab-${activePath.id}`}
              className="animate-in fade-in-0 slide-in-from-bottom-2 duration-300"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-indigo-200">
                <span className="relative flex size-2.5" aria-hidden="true">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-indigo-400 opacity-50" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-indigo-400" />
                </span>
                {activePath.title}
              </div>

              <h3 className="mt-5 text-3xl leading-tight font-semibold text-white md:text-[40px]">
                {activePath.panelTitle}
              </h3>
              <p className="staraigc-muted mt-5 max-w-2xl text-[15px] leading-7 md:text-base">
                {activePath.description}
              </p>

              <div className="mt-6 flex flex-wrap gap-2">
                {activePath.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-indigo-400/20 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-200"
                  >
                    {tag}
                  </span>
                ))}
              </div>

              <div className="mt-8 rounded-2xl border border-dashed border-white/15 bg-black/10 p-5 md:p-6">
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="flex items-center gap-2 font-medium text-white">
                    <BarChart3
                      className="size-4 text-indigo-300"
                      aria-hidden="true"
                    />
                    {activePath.progressLabel}
                  </span>
                  <span className="font-semibold text-indigo-200">
                    {activePath.progress}%
                  </span>
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-400 to-cyan-300 transition-[width] duration-500"
                    style={{ width: `${activePath.progress}%` }}
                  />
                </div>
              </div>

              <ul className="mt-8 grid gap-4">
                {activePath.metrics.map((metric) => (
                  <li
                    key={metric}
                    className="flex items-start gap-3 text-sm leading-6 text-white/80"
                  >
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300">
                      <Check
                        className="size-3.5"
                        strokeWidth={2.5}
                        aria-hidden="true"
                      />
                    </span>
                    {metric}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
