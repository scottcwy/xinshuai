import type { PropsWithChildren } from 'react';

import {
  PublicPageShell,
  type PublicPageShellProps,
} from '@/components/staraigc/public-page-shell';

import { ContactCTA, StarAIGCFooter } from './conversion';
import { StarNavigation } from './navigation-hero';

export function StarPublicShell(
  props: PropsWithChildren<PublicPageShellProps>
) {
  return (
    <PublicPageShell
      {...props}
      navigation={<StarNavigation />}
      cta={<ContactCTA />}
      footer={<StarAIGCFooter />}
    />
  );
}
