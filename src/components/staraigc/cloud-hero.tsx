import type { ReactNode } from 'react';

import {
  CloudDrift,
  type DriftVariant,
} from '@/components/visuals/cloud-drift';

type CloudHeroProps = {
  eyebrow: ReactNode;
  title: ReactNode;
  accent: ReactNode;
  description: ReactNode;
  actionLabel: ReactNode;
  actionHref: string;
  titleId: string;
  dataSection?: string;
  scrollLabel?: ReactNode;
  variant?: DriftVariant;
};

export function CloudHero({
  eyebrow,
  title,
  accent,
  description,
  actionLabel,
  actionHref,
  titleId,
  dataSection,
  scrollLabel = 'SCROLL TO DISCOVER',
  variant = 'cloud',
}: CloudHeroProps) {
  return (
    <section
      data-section={dataSection}
      className="mee-about-hero"
      aria-labelledby={titleId}
    >
      <div className="staraigc-container mee-about-hero-inner">
        <div className="mee-about-pill mee-about-hero-support-reveal">
          <span />
          {eyebrow}
        </div>
        <h1 id={titleId} className="mee-about-hero-title-reveal">
          {title}
          <span>{accent}</span>
        </h1>
        <div className="mee-about-hero-support-reveal flex flex-col items-center">
          <p className="mee-about-hero-copy">{description}</p>
          <a href={actionHref} className="mee-about-light-button">
            {actionLabel}
          </a>
          <div className="mee-about-scroll-cue" aria-hidden="true">
            <span />
            <small>{scrollLabel}</small>
          </div>
        </div>
      </div>
      <CloudDrift variant={variant} />
    </section>
  );
}
