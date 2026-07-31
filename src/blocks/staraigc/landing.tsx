import {
  usePublicBrands,
  usePublicHomeContent,
  usePublicPortfolio,
} from '@/lib/staraigc-public-content';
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
  const home = usePublicHomeContent();
  // Start below-the-fold public requests with the home request so the first
  // visit does not wait for the home response before opening the next APIs.
  usePublicPortfolio();
  usePublicBrands();

  return (
    <div className="staraigc-page isolate min-h-screen">
      <OrbBackground position="fixed" />
      <StarNavigation />
      <main className="relative z-10">
        {home.isPending ? (
          <div className="staraigc-empty min-h-screen pt-40" role="status">
            <h1>正在加载首页内容</h1>
          </div>
        ) : home.isError ? (
          <div className="staraigc-empty min-h-screen pt-40" role="alert">
            <h1>首页内容暂时无法加载</h1>
            <p>请稍后刷新页面重试。</p>
          </div>
        ) : (
          <>
            <StarHero content={home.data.hero} />
            <LearningStatusSection copy={home.data.learning} />
            <StarEcosystemMarquee />
            <CompanyPositioning content={home.data.company} />
            <CoreBusinessSection
              businesses={home.data.businesses}
              section={home.data.businessesSection}
            />
            <StrengthSection />
            <FeaturedCasesSection section={home.data.featuredCases} />
            <CustomerFeedbackSection content={home.data.feedback} />
            <StarFAQ content={home.data.faq} />
            <ContactCTA content={home.data.cta} />
          </>
        )}
        <StarAIGCFooter />
      </main>
    </div>
  );
}
