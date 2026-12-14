import PageShell from '../components/ui/PageShell';
import ArrowLink from '../components/ui/ArrowLink';
import { useHeadwayTiers } from '../hooks/useHeadwayTiers';
import { PAGE_NAMES } from '../../shared/pageNames';
import { FEATURES } from '../../shared/config';
import { OPEN_LIVE_LABEL } from '../../shared/liveWording';
import { LIVE_PATH } from '../../shared/pagePaths';
import { PLANNERS_COPY } from '../../shared/noticeCopy';
import { PAGE_CARDS, cardWords } from '../../shared/featureInventory';
import FeatureCard, { FEATURE_CARD_SIZES, featureCardAsset } from '../components/FeatureCard';
import { featureCardColours, PAGE_PRODUCT } from '../components/cardColours';
import RequestDemoCard from '../components/RequestDemoCard';
import { DataSourceSection, PageHero } from '../components/FeaturePageSections';

/**
 * "For Transit Planners" (CIV-1320). Local only (CIV-1704), so the beta cards 4-6 are too (CIV-1710: they stay local
 * only until their tools are built). Titles are title case (docs/product/decisions/2026-11.md, 2026-11-15); the rest is sentence case. The
 * words are Ryan's, word for word (CIV-1793), in noticeCopy: seven cards in a planner's workflow order (CIV-1710), two
 * sentences each. Layout follows the About page: the wide column, the hero beside the map picture, and pale
 * frequency-colour tints for the feature cards.
 */

// CIV-1873 (Ryan, 2026-11-18): built features take the frequency tints in order down the page and Beta cards, not built
// yet, take one grey (featureCardColours), so a card's colour says what is real today. The picture side alternates.

export default function PlannersPage() {
  const tiers = useHeadwayTiers();
  const colours = featureCardColours(tiers, [...PAGE_CARDS.planners.map(c => !!cardWords(c).beta), false], PAGE_PRODUCT.planners);
  const cDemo = colours[PAGE_CARDS.planners.length];
  return (
    <PageShell variant="wide">

      <PageHero title={PAGE_NAMES.planners} intro={PLANNERS_COPY.intro} picture={featureCardAsset('hero')} />

      <div className={`${FEATURE_CARD_SIZES.full.list} py-16 sm:py-20`}>
        {PAGE_CARDS.planners.map((card, i) => {
          const words = cardWords(card);
          return (
            <FeatureCard key={words.title} title={words.title} color={colours[i]} picture={'picture' in card ? featureCardAsset(card.picture) : null} flip={i % 2 === 1} beta={words.beta}>
              <p>{words.text}</p>
              {/* CIV-1705: the Live card became the delays card (CIV-1710 Q5), keeping its tint; it links to Live only when Live is on. */}
              {card.feature === 'lateness' && FEATURES.live && <ArrowLink href={LIVE_PATH}>{OPEN_LIVE_LABEL}</ArrowLink>}
            </FeatureCard>
          );
        })}
      </div>

      <DataSourceSection />

      {/* CIV-1706 (Ryan, 2026-11-15): the page ends with one ask, this button, with no line above it. It replaces the
          "Get in Touch" section. Ryan, 2026-11-16: it's a feature card, the shared Request a demo card. */}
      <div className="pb-16 sm:pb-20">
        <RequestDemoCard color={cDemo} text={PLANNERS_COPY.demo} flip />
      </div>

    </PageShell>
  );
}
