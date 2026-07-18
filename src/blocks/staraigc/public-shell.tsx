import type { PropsWithChildren, ReactNode } from 'react';

import {
  PublicPageShell,
  type PublicPageShellProps,
} from '@/components/staraigc/public-page-shell';

import { ContactCTA, StarAIGCFooter } from './conversion';
import { StarNavigation } from './navigation-hero';

type StarPublicShellProps = PropsWithChildren<
  Omit<PublicPageShellProps, 'title'> & {
    title?: ReactNode;
    fullBleed?: boolean;
    showCta?: boolean;
  }
>;

export function StarPublicShell({
  children,
  fullBleed = false,
  showCta = true,
  title,
  ...props
}: StarPublicShellProps) {
  if (fullBleed) {
    return (
      <div className="staraigc-page isolate min-h-screen">
        {props.background}
        <StarNavigation />
        <main className="relative z-10">
          {children}
          {showCta ? <ContactCTA /> : null}
        </main>
        <div className="relative z-10">
          <StarAIGCFooter />
        </div>
      </div>
    );
  }

  return (
    <PublicPageShell
      {...props}
      title={title ?? ''}
      children={children}
      navigation={<StarNavigation />}
      cta={showCta ? <ContactCTA /> : null}
      footer={<StarAIGCFooter />}
    />
  );
}
