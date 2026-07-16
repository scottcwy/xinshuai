import { Clock3, Mail, MapPin, Radio } from 'lucide-react';

import { ContactForm } from '@/components/staraigc/contact-form';
import { OrbBackground } from '@/components/visuals/orb-background';
import {
  buildContactMailto,
  emptyContactValues,
  officeLocations,
  validateContact,
} from '@/content/staraigc/contact';
import { siteContent } from '@/content/staraigc/site';

import { StarPublicShell } from './public-shell';

export function ContactPageBlock() {
  return (
    <StarPublicShell
      background={<OrbBackground position="fixed" />}
      eyebrow="开始合作"
      title="联系我们"
      intro="告诉我们你想解决的问题，我们会从真实业务目标开始。"
    >
      <div className="staraigc-contact-layout">
        <aside>
          <h2>让 AI 进入你的业务现场</h2>
          <a href={`mailto:${siteContent.email}`}>
            <Mail />
            {siteContent.email}
          </a>
          <p>
            <MapPin />
            企业项目咨询办公室
            <br />
            南京市 · 远程服务全国客户
          </p>
          <p>
            <Clock3 />
            周一至周五 9:00 - 18:00
          </p>
          <a href={siteContent.xiaohongshu} target="_blank" rel="noreferrer">
            <Radio />
            关注我们 · 小红书
          </a>
        </aside>
        <ContactForm
          initialValues={emptyContactValues}
          services={siteContent.services}
          validate={validateContact}
          buildMailto={buildContactMailto}
        />
      </div>
      <section className="staraigc-subsection">
        <h2>我们的位置</h2>
        <div className="staraigc-glass staraigc-offices">
          {officeLocations.map((office) => (
            <article key={office.city}>
              <span>{office.city}</span>
              <h3>{office.address}</h3>
              <a href={`mailto:${office.email}`}>{office.email}</a>
            </article>
          ))}
        </div>
      </section>
    </StarPublicShell>
  );
}
