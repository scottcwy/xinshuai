import { OrbBackground } from '@/components/visuals/orb-background';

import {
  CompanyPositioning,
  CoreBusinessSection,
  FeaturedCasesSection,
  StrengthSection,
} from './company-sections';
import { ContactCTA, StarAIGCFooter } from './conversion';
import { StarEcosystemMarquee } from './ecosystem-marquee';
import { StarHero, StarNavigation } from './navigation-hero';

export function StarAIGCLanding() {
  return (
    <div className="staraigc-page isolate min-h-screen">
      <OrbBackground position="fixed" fixedTime={2.1} />
      <StarNavigation />
      <main className="relative z-10">
        <StarHero />
        <StarEcosystemMarquee />
        <CompanyPositioning />
        <CoreBusinessSection />
        <StrengthSection />
        <FeaturedCasesSection />
        <ContactCTA />
        <StarAIGCFooter />
      </main>
    </div>
  );
}
