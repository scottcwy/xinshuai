import { ArrowUpRight, CircleCheck, Mail, MenuSquare } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { BackToTop } from '@/components/staraigc/back-to-top';

import { ctaContent, footerColumns } from './content';

export function ContactCTA() {
  return (
    <section
      className="staraigc-section pt-10"
      aria-labelledby="contact-cta-title"
    >
      <div className="staraigc-container">
        <div className="staraigc-glass staraigc-cta-card">
          <div className="staraigc-cta-inner px-5 py-20 text-center md:px-12 md:py-24 lg:py-28">
            <p className="text-sm font-semibold text-[#a7a9ff]">
              {ctaContent.label}
            </p>
            <h2
              id="contact-cta-title"
              className="mx-auto mt-6 max-w-4xl text-4xl leading-[1.08] font-semibold tracking-[-0.04em] text-balance text-white md:text-6xl lg:text-7xl"
            >
              {ctaContent.title}
            </h2>
            <p className="mx-auto mt-6 max-w-2xl text-base leading-8 text-[#c6c6d8] sm:text-lg">
              {ctaContent.description}
            </p>
            <Link
              href={ctaContent.action.href}
              className="staraigc-gradient-button mt-10"
            >
              {ctaContent.action.label}
              <span className="grid size-9 place-items-center rounded-full bg-[#09060e]">
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </span>
            </Link>
            <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-[#b9b9cc]">
              {ctaContent.notes.map((note) => (
                <span key={note} className="inline-flex items-center gap-2">
                  <CircleCheck
                    aria-hidden="true"
                    className="size-4 text-[#a7a9ff]"
                  />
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
          <div className="grid gap-12 lg:grid-cols-[1.25fr_.7fr_.8fr_1fr]">
            <div>
              <img
                src="/logo.png"
                alt="浮光AIGC"
                className="size-36 object-contain"
              />
              <p className="mt-6 max-w-sm leading-7 text-[#b9b9cc]">
                立足南京，专注 AI 应用落地，帮助企业客户与内容团队将 AI
                转化为可执行、可见效的解决方案。
              </p>
              <a
                href="mailto:hello@staraigc.cn"
                className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-white transition hover:text-[#a7a9ff]"
              >
                <Mail aria-hidden="true" className="size-4" />
                hello@staraigc.cn
              </a>
            </div>

            {footerColumns.map((column) => (
              <div key={column.title}>
                <h3 className="mb-5 font-semibold text-white">
                  {column.title}
                </h3>
                <ul className="space-y-3">
                  {column.links.map((link) => (
                    <li key={`${column.title}-${link.label}`}>
                      <Link
                        href={link.href}
                        className="text-sm text-[#b9b9cc] transition hover:text-white"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            <div>
              <h3 className="mb-5 font-semibold text-white">联系我们</h3>
              <p className="text-sm leading-6 text-[#b9b9cc]">
                南京 · 远程服务全国客户
                <br />
                工作流、影像、培训与知识学院业务均可咨询
              </p>
              <Link
                href="/contact"
                className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/12 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/8"
              >
                <MenuSquare aria-hidden="true" className="size-4" />
                业务咨询
              </Link>
            </div>
          </div>

          <div className="mt-14 flex flex-col items-center justify-between gap-5 border-t border-white/8 pt-7 text-center md:flex-row md:text-left">
            <p className="text-sm text-[#b9b9cc]">
              © 2026 浮光AIGC，版权所有。
            </p>
            <p className="text-sm text-[#b9b9cc]">让 AI 进入真实业务现场</p>
          </div>
        </div>
      </footer>
    </>
  );
}
