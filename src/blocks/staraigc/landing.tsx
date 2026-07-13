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
    <div className="staraigc-page min-h-screen">
      <StarNavigation />
      <main>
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
