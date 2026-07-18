import type { PropsWithChildren, ReactNode } from 'react';

export type PublicPageShellProps = PropsWithChildren<{
  eyebrow?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  lead?: ReactNode;
  contentId?: string;
  navigation?: ReactNode;
  cta?: ReactNode;
  footer?: ReactNode;
  background?: ReactNode;
}>;

type PublicPageSectionProps = PublicPageShellProps & {
  headingLevel?: 1 | 2;
};

export function PublicPageSection({
  eyebrow,
  title,
  intro,
  contentId,
  headingLevel = 1,
  children,
}: PublicPageSectionProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h1';

  return (
    <section
      id={contentId}
      className="staraigc-section pt-[144px] md:pt-[168px]"
    >
      <div className="staraigc-container">
        <div className="mx-auto max-w-4xl text-center">
          {eyebrow ? <span className="staraigc-eyebrow">{eyebrow}</span> : null}
          <Heading className="staraigc-section-title mt-6">{title}</Heading>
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
  lead,
  contentId,
  children,
  navigation,
  cta,
  footer,
  background,
}: PublicPageShellProps) {
  return (
    <div className="staraigc-page isolate min-h-screen">
      {background}
      {navigation}
      <main className="relative z-10">
        {lead}
        <PublicPageSection
          eyebrow={eyebrow}
          title={title}
          intro={intro}
          contentId={contentId}
          headingLevel={lead ? 2 : 1}
        >
          {children}
        </PublicPageSection>
        {cta}
      </main>
      <div className="relative z-10">{footer}</div>
    </div>
  );
}
