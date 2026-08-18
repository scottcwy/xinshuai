import type { SVGProps } from 'react';
import { ArrowUpRight, CircleCheck, Mail, MenuSquare } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import {
  usePublicHomeContent,
  usePublicSiteConfig,
  usePublicSocialAccounts,
  type PublicHomeContent,
} from '@/lib/staraigc-public-content';
import { BackToTop } from '@/components/staraigc/back-to-top';

import {
  ctaContent as fallbackCtaContent,
  footerColumns as fallbackFooterColumns,
} from './content';

function ChannelsIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M19.194 3.181c1.162-.47 2.155-.019 2.672 1.277C23.26 7.944 20 21.133 17.441 21.133c-.828 0-1.657-.688-2.624-1.926a23 23 0 0 1-1.357-1.974c-.374-.6-.742-1.232-1.095-1.87L12 14.69l-.018.032a44 44 0 0 1-1.442 2.511c-.467.75-.922 1.416-1.358 1.974-.966 1.238-1.795 1.926-2.623 1.926C4 21.133.74 7.943 2.133 4.458C2.651 3.162 3.644 2.71 4.806 3.18c.842.34 1.772 1.156 2.81 2.376A32 32 0 0 1 9.548 8.11a59 59 0 0 1 2.137 3.36l.316.538.316-.538a62 62 0 0 1 1.696-2.71l.44-.65a32 32 0 0 1 1.931-2.553c1.039-1.22 1.968-2.035 2.81-2.376M4.324 4.353c-.49-.199-.743-.084-1.005.57-.457 1.145-.265 4.028.413 7.264l.158.724.174.733c.856 3.46 2.087 6.224 2.495 6.224.28 0 .889-.506 1.615-1.436.405-.518.835-1.148 1.28-1.863.362-.581.72-1.194 1.063-1.816l.415-.767.348-.671-.364-.638-.332-.566a58 58 0 0 0-2.09-3.287 31 31 0 0 0-1.852-2.45c-.916-1.077-1.716-1.778-2.318-2.021m16.356.57c-.261-.654-.514-.769-1.005-.57-.602.243-1.402.944-2.317 2.02a31 31 0 0 0-1.852 2.45 56 56 0 0 0-1.687 2.615l-.574.962-.527.915.181.35.245.465a43 43 0 0 0 1.401 2.438 22 22 0 0 0 1.28 1.864c.727.93 1.336 1.436 1.616 1.436.408 0 1.639-2.763 2.494-6.224l.174-.733c.805-3.523 1.063-6.758.571-7.987" />
    </svg>
  );
}

function XiaohongshuIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M22.405 9.879c.002.016.01.02.07.019h.725a.797.797 0 0 0 .78-.972.794.794 0 0 0-.884-.618.795.795 0 0 0-.692.794c0 .101-.002.666.001.777zm-11.509 4.808c-.203.001-1.353.004-1.685.003a2.528 2.528 0 0 1-.766-.126.025.025 0 0 0-.03.014L7.7 16.127a.025.025 0 0 0 .01.032c.111.06.336.124.495.124.66.01 1.32.002 1.981 0 .01 0 .02-.006.023-.015l.712-1.545a.025.025 0 0 0-.024-.036zM.477 9.91c-.071 0-.076.002-.076.01a.834.834 0 0 0-.01.08c-.027.397-.038.495-.234 3.06-.012.24-.034.389-.135.607-.026.057-.033.042.003.112.046.092.681 1.523.787 1.74.008.015.011.02.017.02.008 0 .033-.026.047-.044.147-.187.268-.391.371-.606.306-.635.44-1.325.486-1.706.014-.11.021-.22.03-.33l.204-2.616.022-.293c.003-.029 0-.033-.03-.034zm7.203 3.757a1.427 1.427 0 0 1-.135-.607c-.004-.084-.031-.39-.235-3.06a.443.443 0 0 0-.01-.082c-.004-.011-.052-.008-.076-.008h-1.48c-.03.001-.034.005-.03.034l.021.293c.076.982.153 1.964.233 2.946.05.4.186 1.085.487 1.706.103.215.223.419.37.606.015.018.037.051.048.049.02-.003.742-1.642.804-1.765.036-.07.03-.055.003-.112zm3.861-.913h-.872a.126.126 0 0 1-.116-.178l1.178-2.625a.025.025 0 0 0-.023-.035l-1.318-.003a.148.148 0 0 1-.135-.21l.876-1.954a.025.025 0 0 0-.023-.035h-1.56c-.01 0-.02.006-.024.015l-.926 2.068c-.085.169-.314.634-.399.938a.534.534 0 0 0-.02.191.46.46 0 0 0 .23.378.981.981 0 0 0 .46.119h.59c.041 0-.688 1.482-.834 1.972a.53.53 0 0 0-.023.172.465.465 0 0 0 .23.398c.15.092.342.12.475.12l1.66-.001c.01 0 .02-.006.023-.015l.575-1.28a.025.025 0 0 0-.024-.035zm-6.93-4.937H3.1a.032.032 0 0 0-.034.033c0 1.048-.01 2.795-.01 6.829 0 .288-.269.262-.28.262h-.74c-.04.001-.044.004-.04.047.001.037.465 1.064.555 1.263.01.02.03.033.051.033.157.003.767.009.938-.014.153-.02.3-.06.438-.132.3-.156.49-.419.595-.765.052-.172.075-.353.075-.533.002-2.33 0-4.66-.007-6.991a.032.032 0 0 0-.032-.032zm11.784 6.896c0-.014-.01-.021-.024-.022h-1.465c-.048-.001-.049-.002-.05-.049v-4.66c0-.072-.005-.07.07-.07h.863c.08 0 .075.004.075-.074V8.393c0-.082.006-.076-.08-.076h-3.5c-.064 0-.075-.006-.075.073v1.445c0 .083-.006.077.08.077h.854c.075 0 .07-.004.07.07v4.624c0 .095.008.084-.085.084-.37 0-1.11-.002-1.304 0-.048.001-.06.03-.06.03l-.697 1.519s-.014.025-.008.036c.006.01.013.008.058.008 1.748.003 3.495.002 5.243.002.03-.001.034-.006.035-.033v-1.539zm4.177-3.43c0 .013-.007.023-.02.024-.346.006-.692.004-1.037.004-.014-.002-.022-.01-.022-.024-.005-.434-.007-.869-.01-1.303 0-.072-.006-.071.07-.07l.733-.003c.041 0 .081.002.12.015.093.025.16.107.165.204.006.431.002 1.153.001 1.153zm2.67.244a1.953 1.953 0 0 0-.883-.222h-.18c-.04-.001-.04-.003-.042-.04V10.21c0-.132-.007-.263-.025-.394a1.823 1.823 0 0 0-.153-.53 1.533 1.533 0 0 0-.677-.71 2.167 2.167 0 0 0-1-.258c-.153-.003-.567 0-.72 0-.07 0-.068.004-.068-.065V7.76c0-.031-.01-.041-.046-.039H17.93s-.016 0-.023.007c-.006.006-.008.012-.008.023v.546c-.008.036-.057.015-.082.022h-.95c-.022.002-.028.008-.03.032v1.481c0 .09-.004.082.082.082h.913c.082 0 .072.128.072.128V11.19s.003.117-.06.117h-1.482c-.068 0-.06.082-.06.082v1.445s-.01.068.064.068h1.457c.082 0 .076-.006.076.079v3.225c0 .088-.007.081.082.081h1.43c.09 0 .082.007.082-.08v-3.27c0-.029.006-.035.033-.035l2.323-.003c.098 0 .191.02.28.061a.46.46 0 0 1 .274.407c.008.395.003.79.003 1.185 0 .259-.107.367-.33.367h-1.218c-.023.002-.029.008-.028.033.184.437.374.871.57 1.303a.045.045 0 0 0 .04.026c.17.005.34.002.51.003.15-.002.517.004.666-.01a2.03 2.03 0 0 0 .408-.075c.59-.18.975-.698.976-1.313v-1.981c0-.128-.01-.254-.034-.38 0 .078-.029-.641-.724-.998z" />
    </svg>
  );
}

function DouyinIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </svg>
  );
}

function XIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z" />
    </svg>
  );
}

const socialIcons = {
  视频号: ChannelsIcon,
  小红书: XiaohongshuIcon,
  抖音: DouyinIcon,
  X: XIcon,
} as const;

export function ContactCTA({
  content: suppliedContent,
}: {
  content?: PublicHomeContent['cta'];
}) {
  const home = usePublicHomeContent();
  // SSR 首屏 / 数据未加载时先用静态内容兜底，避免页面底部 CTA 区域空白。
  const content = suppliedContent || home.data?.cta || fallbackCtaContent;
  if (!content) return null;

  // 数据未就绪时渲染同高骨架，而不是 fallback 内容：fallback 与后台真实
  // 内容高度不同，切换会产生可见跳动（/team 等页面加载期 CTA 高度突变）。
  // 骨架与真实内容高度一致，数据到达后视觉无跳动；请求失败才回退 fallback。
  if (!suppliedContent && home.isPending) {
    return (
      <section className="staraigc-section pt-10" aria-hidden="true">
        <div className="staraigc-container">
          <div className="staraigc-glass staraigc-cta-card staraigc-cta-skeleton" />
        </div>
      </section>
    );
  }

  return (
    <section
      className="staraigc-section pt-10"
      aria-labelledby="contact-cta-title"
    >
      <div className="staraigc-container">
        <div className="staraigc-glass staraigc-cta-card">
          <div className="staraigc-cta-inner relative z-10 px-5 py-20 text-center md:px-12 md:py-24 lg:py-28">
            <p className="text-sm font-semibold text-[#a7a9ff]">
              {content.label}
            </p>
            <h2
              id="contact-cta-title"
              className="mx-auto mt-6 max-w-4xl text-4xl leading-[1.08] font-semibold tracking-[-0.04em] text-balance text-white md:text-6xl lg:text-7xl"
            >
              {content.title}
            </h2>
            <p className="mx-auto mt-6 max-w-2xl text-base leading-8 text-[#c6c6d8] sm:text-lg">
              {content.description}
            </p>
            <Link
              href={content.action.href}
              className="staraigc-gradient-button mt-10"
            >
              {content.action.label}
              <span className="grid size-9 place-items-center rounded-full bg-[#09060e]">
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </span>
            </Link>
            <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-[#b9b9cc]">
              {content.notes.map((note) => (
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

// 配置未加载完成（SSR 首屏或接口失败）时先用静态内容兜底，避免页脚变成空栏。
const fallbackSiteConfig = {
  footerText: '浮光AIGC',
  contactEmail: 'hello@staraigc.cn',
  address: null,
  contactPhone: null,
  icpNumber: null,
  icpUrl: null,
  footerSlogan: '让 AI 进入真实业务现场',
} as const;

export function StarAIGCFooter() {
  const siteConfig = usePublicSiteConfig();
  const socialAccounts = usePublicSocialAccounts();
  const site = siteConfig.data ?? fallbackSiteConfig;
  const footerColumns = siteConfig.data?.footerColumns ?? fallbackFooterColumns;

  return (
    <>
      <BackToTop label="回到页面顶部" />
      <footer className="pt-16 pb-8">
        <div className="staraigc-container">
          <div className="grid gap-12 lg:grid-cols-[1.25fr_.7fr_.8fr_1fr]">
            <div>
              <p className="max-w-sm leading-7 text-[#b9b9cc]">
                {site.footerText}
              </p>
              {site.contactEmail ? (
                <a
                  href={`mailto:${site.contactEmail}`}
                  className="mt-4 inline-flex min-h-11 items-center gap-2 py-2 text-sm font-semibold text-white transition hover:text-[#a7a9ff]"
                >
                  <Mail aria-hidden="true" className="size-4" />
                  {site.contactEmail}
                </a>
              ) : null}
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
                        className="inline-flex min-h-11 items-center py-2 text-sm text-[#b9b9cc] transition hover:text-white"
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
                {site.address || site.contactPhone}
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

          <div className="mt-14 flex flex-col items-center justify-between gap-5 pt-7 text-center md:flex-row md:text-left">
            <div className="flex flex-col gap-1">
              <p className="text-sm text-[#b9b9cc]">{site.footerText}</p>
              {site.icpNumber ? (
                <p className="text-sm text-[#b9b9cc]">
                  {site.icpUrl ? (
                    <a
                      href={site.icpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="transition hover:text-white hover:underline"
                    >
                      {site.icpNumber}
                    </a>
                  ) : (
                    site.icpNumber
                  )}
                </p>
              ) : null}
            </div>
            <nav aria-label="社交媒体" className="flex items-center gap-2">
              {(socialAccounts.data || []).map((social) => {
                const Icon =
                  socialIcons[social.name as keyof typeof socialIcons] ||
                  MenuSquare;

                return (
                  <a
                    key={social.id}
                    href={social.url || undefined}
                    aria-label={social.name}
                    title={social.name}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="grid size-11 place-items-center rounded-full border border-white/10 text-[#b9b9cc] transition hover:border-[#a7a9ff]/45 hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a7a9ff]"
                  >
                    {social.logoImage ? (
                      <img
                        src={social.logoImage.url}
                        alt={social.name}
                        className="size-[18px] object-contain"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <Icon className="size-[18px]" />
                    )}
                  </a>
                );
              })}
            </nav>
            <p className="text-sm text-[#b9b9cc]">{site.footerSlogan}</p>
          </div>
        </div>
      </footer>
    </>
  );
}
