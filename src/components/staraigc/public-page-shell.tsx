import type { PropsWithChildren, ReactNode } from 'react';

import { ContactCTA, StarAIGCFooter } from '@/blocks/staraigc/conversion';
import { StarNavigation } from '@/blocks/staraigc/navigation-hero';

type SectionProps = PropsWithChildren<{
  eyebrow?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
}>;

export function PublicPageSection({
  eyebrow,
  title,
  intro,
  children,
}: SectionProps) {
  return (
    <section className="staraigc-section pt-[144px] md:pt-[168px]">
      <div className="staraigc-container">
        <div className="mx-auto max-w-4xl text-center">
          {eyebrow ? <span className="staraigc-eyebrow">{eyebrow}</span> : null}
          <h1 className="staraigc-section-title mt-6">{title}</h1>
          {intro ? (
            <p className="staraigc-muted mx-auto mt-5 max-w-2xl text-lg leading-8">
              {intro}
            </p>
          ) : null}
        </div>

        {children ? <div className="mt-14">{children}</div> : null}
      </div>
    </section>
  );
}

export function PublicPageShell({
  eyebrow,
  title,
  intro,
  children,
}: SectionProps) {
  return (
    <div className="staraigc-page min-h-screen">
      <StarNavigation />
      <main>
        <PublicPageSection eyebrow={eyebrow} title={title} intro={intro}>
          {children}
        </PublicPageSection>
        <ContactCTA />
      </main>
      <StarAIGCFooter />
    </div>
  );
}
