import { ArrowUpRight, Mail, MapPin, Radio } from 'lucide-react';

import { ContactForm } from '@/components/staraigc/contact-form';
import { OrbBackground } from '@/components/visuals/orb-background';
import {
  buildContactMailto,
  emptyContactValues,
  validateContact,
} from '@/content/staraigc/contact';
import { siteContent } from '@/content/staraigc/site';

import { StarPublicShell } from './public-shell';

export function ContactPageBlock() {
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
                />
              </figure>
              <article className="staraigc-contact-info-card">
                <span className="staraigc-contact-card__glow" />
                <p>与我们合作</p>
                <h2>让 AI 进入你的业务现场</h2>
                <a href={`mailto:${siteContent.email}`}>
                  {siteContent.email}
                  <ArrowUpRight />
                </a>
                <p className="staraigc-contact-info-card__location">
                  南京总部 · 远程服务全国客户
                </p>
              </article>
            </div>

            <ContactForm
              initialValues={emptyContactValues}
              services={siteContent.services}
              validate={validateContact}
              buildMailto={buildContactMailto}
            />
          </div>

          <div className="staraigc-contact-channels">
            <a
              className="staraigc-contact-channel staraigc-contact-channel--amber"
              href={`mailto:${siteContent.email}`}
            >
              <span className="staraigc-contact-card__glow" />
              <span className="staraigc-contact-channel__icon">
                <Mail />
              </span>
              <span>
                <strong>邮件咨询</strong>
                <small>{siteContent.email}</small>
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
                <small>远程服务全国客户</small>
              </span>
            </article>
            <a
              className="staraigc-contact-channel staraigc-contact-channel--green"
              href={siteContent.xiaohongshu}
              target="_blank"
              rel="noreferrer"
            >
              <span className="staraigc-contact-card__glow" />
              <span className="staraigc-contact-channel__icon">
                <Radio />
              </span>
              <span>
                <strong>即时联系</strong>
                <small>关注我们 · 小红书</small>
              </span>
              <ArrowUpRight className="staraigc-contact-channel__arrow" />
            </a>
          </div>
        </div>
      </section>
    </StarPublicShell>
  );
}
