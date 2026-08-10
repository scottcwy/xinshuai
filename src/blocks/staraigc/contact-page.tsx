import { ArrowUpRight, Mail, MapPin, Radio } from 'lucide-react';

import {
  usePublicSiteConfig,
  usePublicSocialAccounts,
} from '@/lib/staraigc-public-content';
import { useStableHeight } from '@/hooks/use-stable-height';
import { ContactForm } from '@/components/staraigc/contact-form';
import { OrbBackground } from '@/components/visuals/orb-background';
import {
  emptyContactValues,
  validateContact,
} from '@/content/staraigc/contact';

import { StarPublicShell } from './public-shell';

export function ContactPageBlock() {
  const stable = useStableHeight();
  const channelsStable = useStableHeight();
  const siteConfig = usePublicSiteConfig();
  const socialAccounts = usePublicSocialAccounts();
  const xiaohongshu = socialAccounts.data?.find(
    (account) => account.name === '小红书'
  );

  return (
    <StarPublicShell
      background={<OrbBackground position="fixed" />}
      fullBleed
      showCta={false}
    >
      <section className="staraigc-contact-hero">
        <div className="staraigc-container">
          <div className="staraigc-contact-hero__copy">
            <span className="staraigc-contact-hero__eyebrow mee-about-pill mee-about-hero-support-reveal">
              <span aria-hidden="true" />
              联系我们
            </span>
            <h1 className="mee-about-hero-title-reveal">
              <span>让我们开始</span>
              <span>一场对话。</span>
            </h1>
          </div>

          <div className="staraigc-contact-workspace">
            <div className="staraigc-contact-workspace__aside">
              <figure className="staraigc-contact-image-card">
                <img
                  src="/meeai-contact/ai-hand.png"
                  alt="AI 技术与人的创意协作"
                  width={2000}
                  height={2000}
                />
              </figure>
              <article className="staraigc-contact-info-card">
                <span className="staraigc-contact-card__glow" />
                <p>与我们合作</p>
                <h2>让 AI 进入你的业务现场</h2>
                {siteConfig.data ? (
                  <a href={`mailto:${siteConfig.data.contactEmail}`}>
                    {siteConfig.data.contactEmail}
                    <ArrowUpRight />
                  </a>
                ) : null}
                <p className="staraigc-contact-info-card__location">
                  {siteConfig.data?.address}
                </p>
              </article>
            </div>

            <div ref={stable.ref} style={{ ...stable.style, minWidth: 0 }}>
              {siteConfig.isPending ? (
                <div
                  className="staraigc-contact-form-skeleton"
                  role="status"
                  aria-label="正在加载咨询服务"
                >
                  <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-lg" />
                  <span className="staraigc-skeleton staraigc-skeleton-line" />
                  <span className="staraigc-skeleton staraigc-skeleton-line" />
                  <span className="staraigc-skeleton staraigc-skeleton-line" />
                  <span className="staraigc-skeleton staraigc-skeleton-line-md" />
                  <span className="staraigc-skeleton staraigc-skeleton-line" />
                  <span className="staraigc-skeleton staraigc-skeleton-line-sm" />
                </div>
              ) : siteConfig.isError ? (
                <div className="staraigc-empty" role="alert">
                  <h2>咨询服务暂时不可用</h2>
                  <p>站点联系配置尚未发布，请稍后刷新页面。</p>
                </div>
              ) : (
                <ContactForm
                  initialValues={emptyContactValues}
                  validate={validateContact}
                />
              )}
            </div>
          </div>

          <div ref={channelsStable.ref} style={channelsStable.style}>
            {siteConfig.isPending ? (
              <div
                className="staraigc-contact-channels"
                role="status"
                aria-label="正在加载联系方式"
              >
                {[0, 1, 2].map((index) => (
                  <div
                    key={index}
                    className="staraigc-contact-channel staraigc-contact-channel--skeleton"
                  >
                    <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-md" />
                    <span className="staraigc-skeleton staraigc-skeleton-line" />
                    <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-sm" />
                  </div>
                ))}
              </div>
            ) : siteConfig.data ? (
              <div className="staraigc-contact-channels">
                <a
                  className="staraigc-contact-channel staraigc-contact-channel--amber"
                  href={`mailto:${siteConfig.data.contactEmail}`}
                >
                  <span className="staraigc-contact-card__glow" />
                  <span className="staraigc-contact-channel__icon">
                    <Mail />
                  </span>
                  <span>
                    <strong>邮件咨询</strong>
                    <small>{siteConfig.data.contactEmail}</small>
                  </span>
                  <ArrowUpRight className="staraigc-contact-channel__arrow" />
                </a>
                <article className="staraigc-contact-channel staraigc-contact-channel--indigo">
                  <span className="staraigc-contact-card__glow" />
                  <span className="staraigc-contact-channel__icon">
                    <MapPin />
                  </span>
                  <span>
                    <strong>南京总部</strong>
                    <small>{siteConfig.data?.address}</small>
                  </span>
                </article>
                {xiaohongshu?.url ? (
                  <a
                    className="staraigc-contact-channel staraigc-contact-channel--green"
                    href={xiaohongshu.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span className="staraigc-contact-card__glow" />
                    <span className="staraigc-contact-channel__icon">
                      {xiaohongshu.logoImage ? (
                        <img
                          src={xiaohongshu.logoImage.url}
                          alt="小红书"
                          className="size-6 object-contain"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <Radio />
                      )}
                    </span>
                    <span>
                      <strong>即时联系</strong>
                      <small>关注我们 · 小红书</small>
                    </span>
                    <ArrowUpRight className="staraigc-contact-channel__arrow" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </StarPublicShell>
  );
}
