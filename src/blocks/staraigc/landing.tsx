import { OrbBackground } from '@/components/visuals/orb-background';

import {
  CompanyPositioning,
  CoreBusinessSection,
  FeaturedCasesSection,
  StrengthSection,
} from './company-sections';
import { ContactCTA, StarAIGCFooter } from './conversion';
import { CustomerFeedbackSection } from './customer-feedback';
import { StarEcosystemMarquee } from './ecosystem-marquee';
import { StarFAQ } from './faq';
import { LearningStatusSection } from './learning-status';
import { StarHero, StarNavigation } from './navigation-hero';

export function StarAIGCLanding() {
  return (
    <div className="staraigc-page isolate min-h-screen">
      <OrbBackground position="fixed" />
      <StarNavigation />
      <main className="relative z-10">
        <StarHero />
        <LearningStatusSection />
        <StarEcosystemMarquee />
        <CompanyPositioning />
        <CoreBusinessSection />
        <StrengthSection />
        <FeaturedCasesSection />
        <CustomerFeedbackSection />
        <StarFAQ />
        <ContactCTA />
        <StarAIGCFooter />
      </main>
    </div>
  );
}
