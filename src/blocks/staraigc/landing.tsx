import { OrbBackground } from '@/components/visuals/orb-background';

import { StarAcademyResources, StarOutcomes, StarProof } from './academy-proof';
import { ConversionSections } from './conversion';
import {
  StarEcosystemMarquee,
  StarHero,
  StarNavigation,
} from './navigation-hero';
import { StarCourseFamilies, StarLearningPaths } from './training-showcase';

export function StarAIGCLanding() {
  return (
    <div className="staraigc-page isolate min-h-screen">
      <OrbBackground />
      <StarNavigation />
      <main className="relative z-10">
        <StarHero />
        <StarEcosystemMarquee />
        <StarCourseFamilies />
        <StarLearningPaths />
        <StarAcademyResources />
        <StarOutcomes />
        <StarProof />
        <ConversionSections />
      </main>
    </div>
  );
}
