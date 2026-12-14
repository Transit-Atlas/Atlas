import PageShell from '../components/ui/PageShell';
import { useHeadwayTiers } from '../hooks/useHeadwayTiers';
import { PAGE_NAMES } from '../../shared/pageNames';
import { RESEARCHERS_INTRO_TEXT, RESEARCHERS_COPY } from '../../shared/noticeCopy';
import { PAGE_CARDS, cardWords } from '../../shared/featureInventory';
import FeatureCard, { FEATURE_CARD_SIZES, featureCardAsset } from '../components/FeatureCard';
import { featureCardColours, PAGE_PRODUCT } from '../components/cardColours';
import RequestDemoCard from '../components/RequestDemoCard';
import { DataSourceSection, PageHero } from '../components/FeaturePageSections';

/**
 * "For Researchers" (CIV-1709), built around History (Ryan, 2026-11-15: "things like history might be good for
 * researchers right", then 1). Local only, like the For Transit Planners page, until History goes public. It mirrors
 * PlannersPage: the same hero, its line the About intro in the bold lead style (the bold line above it is gone, CIV-1793 Q10), shared feature
 * cards with alternating picture sides, the same "Where the Data Comes From" section and the shared Request a demo card
 * at the end (Ryan, 2026-11-16). The card words are Ryan's, word for word (CIV-1793), in noticeCopy. Cards with no
 * picture yet pass null.
 */


export default function ResearchersPage() {
  const tiers = useHeadwayTiers();
  // CIV-1873: built cards take the frequency tints in order, a Beta card the one grey (featureCardColours).
  const colours = featureCardColours(tiers, [...PAGE_CARDS.researchers.map(c => !!cardWords(c).beta), false], PAGE_PRODUCT.researchers);
  const cDemo = colours[PAGE_CARDS.researchers.length];
  return (
    <PageShell variant="wide">

      <PageHero title={PAGE_NAMES.researchers} intro={RESEARCHERS_INTRO_TEXT} picture={featureCardAsset('hero')} boldIntro />

      <div className={`${FEATURE_CARD_SIZES.full.list} py-16 sm:py-20`}>
        {PAGE_CARDS.researchers.map((card, i) => {
          const words = cardWords(card);
          return (
            <FeatureCard key={words.title} title={words.title} color={colours[i]} picture={'picture' in card ? featureCardAsset(card.picture) : null} flip={i % 2 === 1} beta={words.beta}>
              <p>{words.text}</p>
            </FeatureCard>
          );
        })}
      </div>

      <DataSourceSection />

      {/* Ryan, 2026-11-16 (CIV-1709): the page ends with the shared Request a demo card, the same as Planners. */}
      <div className="pb-16 sm:pb-20">
        <RequestDemoCard color={cDemo} text={RESEARCHERS_COPY.demo} flip />
      </div>

    </PageShell>
  );
}
