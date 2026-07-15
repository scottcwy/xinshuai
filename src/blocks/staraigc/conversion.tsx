import { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleCheck,
  Mail,
  MenuSquare,
  Sparkles,
} from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { BackToTop } from '@/components/staraigc/back-to-top';

import { coursePlans, ctaContent, faqItems, footerColumns } from './content';

export function CoursePlans() {
  const [view, setView] = useState<'personal' | 'enterprise'>('personal');

  return (
    <section className="staraigc-section" aria-labelledby="course-plans-title">
      <div className="staraigc-container">
        <div className="mx-auto mb-12 max-w-3xl text-center">
          <span className="staraigc-eyebrow">课程方案</span>
          <h2 id="course-plans-title" className="staraigc-section-title">
            按你的目标，选择
            <span className="staraigc-gradient-text">合适的学习方式。</span>
          </h2>
          <p className="staraigc-muted mt-5 text-lg font-light">
            课程价格与开班安排会根据班型和交付方式更新，欢迎先联系我们获取近期方案。
          </p>
        </div>

        <div className="mb-12 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setView('personal')}
            className={`rounded-full px-5 py-2.5 text-sm font-bold transition ${
              view === 'personal'
                ? 'bg-indigo-500 text-white shadow-[0_10px_30px_rgba(99,102,241,.28)]'
                : 'staraigc-muted border border-white/10 bg-white/5'
            }`}
          >
            个人学习
          </button>
          <button
            type="button"
            onClick={() => setView('enterprise')}
            className={`rounded-full px-5 py-2.5 text-sm font-bold transition ${
              view === 'enterprise'
                ? 'bg-indigo-500 text-white shadow-[0_10px_30px_rgba(99,102,241,.28)]'
                : 'staraigc-muted border border-white/10 bg-white/5'
            }`}
          >
            企业培训
          </button>
        </div>

        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {coursePlans.map((plan, index) => {
            const recommended =
              'recommended' in plan && plan.recommended === true;
            const dimmed =
              (view === 'personal' && index === 2) ||
              (view === 'enterprise' && index !== 2);

            return (
              <article
                key={plan.name}
                className={`staraigc-glass relative flex min-h-[420px] flex-col p-8 md:p-10 ${
                  recommended
                    ? 'border-2 !border-indigo-500 shadow-[0_24px_80px_rgba(99,102,241,.14)]'
                    : ''
                } ${dimmed ? 'opacity-55' : 'opacity-100'}`}
              >
                {recommended ? (
                  <span className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-500 px-4 py-1 text-xs font-bold tracking-[0.16em] text-white uppercase">
                    推荐
                  </span>
                ) : null}
                <h3 className="text-2xl font-bold text-white">{plan.name}</h3>
                <p className="staraigc-muted mt-2 min-h-12 text-sm">
                  {plan.audience}
                </p>
                <p className="my-8 text-4xl font-bold text-white">
                  {plan.value}
                  <span className="staraigc-muted ml-2 text-sm font-normal">
                    获取具体方案
                  </span>
                </p>
                <ul className="mb-10 space-y-4">
                  {plan.features.map((feature) => (
                    <li
                      key={feature}
                      className="flex items-start gap-3 text-sm text-white/80"
                    >
                      <Check className="mt-0.5 size-4 shrink-0 text-indigo-400" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <Link
                  href="/contact"
                  className={`mt-auto inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-bold transition hover:-translate-y-0.5 ${
                    recommended
                      ? 'bg-indigo-500 text-white shadow-[0_12px_32px_rgba(99,102,241,.28)]'
                      : 'border border-white/10 bg-white/7 text-white hover:bg-white/12'
                  }`}
                >
                  {plan.action}
                  <ArrowUpRight className="size-4" />
                </Link>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function TrainingFAQ() {
  return (
    <section className="staraigc-section" aria-labelledby="training-faq-title">
      <div className="staraigc-container">
        <div className="mx-auto mb-12 max-w-3xl text-center">
          <span className="staraigc-eyebrow">常见问题</span>
          <h2 id="training-faq-title" className="staraigc-section-title">
            关于课程，你可能
            <span className="staraigc-gradient-text">还想了解这些。</span>
          </h2>
        </div>

        <div className="mx-auto max-w-4xl space-y-4">
          {faqItems.map((item, index) => (
            <details
              key={item.question}
              className="staraigc-glass group px-6 py-1 open:border-indigo-500/40 open:bg-indigo-500/6 md:px-8"
              open={index === 0}
            >
              <summary className="flex cursor-pointer list-none items-center gap-4 py-6 text-lg font-bold text-white md:text-xl [&::-webkit-details-marker]:hidden">
                <span className="text-sm text-indigo-400">
                  {String(index + 1).padStart(2, '0')}.
                </span>
                <span className="flex-1">{item.question}</span>
                <ChevronDown className="size-5 transition-transform duration-300 group-open:rotate-180" />
              </summary>
              <p className="staraigc-muted border-t border-white/8 pt-5 pb-6 leading-7">
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ContactCTA() {
  return (
    <section
      className="staraigc-section pt-10"
      aria-labelledby="contact-cta-title"
    >
      <div className="staraigc-container">
        <div className="staraigc-cta-card">
          <span className="absolute top-[20%] left-[10%] z-[2] size-2 [animation:staraigc-float-particle_10s_ease-in-out_infinite_alternate] rounded-full bg-indigo-500/40" />
          <span className="absolute right-[15%] bottom-[20%] z-[2] size-3 [animation:staraigc-float-particle_10s_ease-in-out_-3s_infinite_alternate] rounded-full bg-indigo-500/30" />
          <span className="absolute top-[68%] left-[78%] z-[2] size-1.5 [animation:staraigc-float-particle_10s_ease-in-out_-5s_infinite_alternate] rounded-full bg-indigo-500/50" />
          <div className="staraigc-cta-inner px-5 py-20 text-center md:px-12 md:py-24 lg:py-28">
            <span className="staraigc-eyebrow">
              <Sparkles className="size-4" />
              {ctaContent.eyebrow}
            </span>
            <h2
              id="contact-cta-title"
              className="mx-auto mt-6 max-w-4xl text-4xl leading-[1.08] font-bold tracking-[-0.055em] text-white md:text-6xl lg:text-7xl"
            >
              {ctaContent.title}
              <span className="staraigc-gradient-text mt-2">
                {ctaContent.accent}
              </span>
            </h2>
            <p className="staraigc-muted mx-auto mt-6 max-w-2xl text-lg leading-8">
              {ctaContent.description}
            </p>
            <Link
              href={ctaContent.action.href}
              className="staraigc-gradient-button mt-10"
            >
              {ctaContent.action.label}
              <span className="grid size-9 place-items-center rounded-full bg-[#09060e]">
                <ArrowUpRight className="size-4" />
              </span>
            </Link>
            <div className="staraigc-muted mt-8 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm">
              {ctaContent.notes.map((note) => (
                <span key={note} className="inline-flex items-center gap-2">
                  <CircleCheck className="size-4 text-indigo-400" />
                  {note}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function StarAIGCFooter() {
  return (
    <>
      <BackToTop label="回到页面顶部" />
      <footer className="border-t border-white/8 pt-16 pb-8">
        <div className="staraigc-container">
          <div className="grid gap-12 lg:grid-cols-[1.25fr_.7fr_.7fr_1fr]">
            <div>
              <img
                src="/staraigc-logo.png"
                alt="星枢 AI"
                className="h-12 w-auto object-contain"
              />
              <p className="staraigc-muted mt-6 max-w-sm leading-7">
                面向创作者与企业团队的 AIGC 实战培训，让 AI 进入真实业务现场。
              </p>
              <a
                href="mailto:hello@staraigc.cn"
                className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-white transition hover:text-indigo-300"
              >
                <Mail className="size-4" />
                hello@staraigc.cn
              </a>
            </div>

            {footerColumns.map((column) => (
              <div key={column.title}>
                <h3 className="mb-5 font-bold text-white">{column.title}</h3>
                <ul className="space-y-3">
                  {column.links.map((link) => (
                    <li key={`${column.title}-${link.href}`}>
                      {link.href.startsWith('http') ? (
                        <a
                          href={link.href}
                          target="_blank"
                          rel="noreferrer"
                          className="staraigc-muted text-sm transition hover:text-white"
                        >
                          {link.label}
                        </a>
                      ) : (
                        <Link
                          href={link.href}
                          className="staraigc-muted text-sm transition hover:text-white"
                        >
                          {link.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            <div>
              <h3 className="mb-5 font-bold text-white">联系我们</h3>
              <p className="staraigc-muted text-sm leading-6">
                南京 · 远程服务全国客户
                <br />
                课程培训与企业内训均可咨询
              </p>
              <Link
                href="/contact"
                className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/6 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                <MenuSquare className="size-4" />
                打开联系页面
              </Link>
            </div>
          </div>

          <div className="mt-14 flex flex-col items-center justify-between gap-5 border-t border-white/8 pt-7 text-center md:flex-row md:text-left">
            <p className="staraigc-muted text-sm">© 2026 星枢 AI，版权所有。</p>
            <p className="staraigc-muted text-sm">
              面向创作者与企业团队的 AIGC 实战培训品牌站
            </p>
          </div>
        </div>
      </footer>
    </>
  );
}

export function ConversionSections() {
  return (
    <>
      <CoursePlans />
      <TrainingFAQ />
      <ContactCTA />
      <StarAIGCFooter />
    </>
  );
}
