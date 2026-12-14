import PageShell from '../components/ui/PageShell';
import ArrowLink from '../components/ui/ArrowLink';
import { useHeadwayTiers } from '../hooks/useHeadwayTiers';
import { AI_ASSISTANT_COPY, LIVE_PRODUCT_COPY, mcpProductCopy, STUDIO_PRODUCT_COPY, type FeatureCardCopy } from '../../shared/noticeCopy';
import { PAGE_CARDS, cardWords, type PageCard } from '../../shared/featureInventory';
import { FEATURES, FEATURE_ROUTES, MCP_TESTED_WITH_ENABLED } from '../../shared/rules/flags';
import { coverageAgenciesText } from '../../shared/rules/coverage';
import { redistributionExcludedSlugs } from '../../shared/rules/redistribution';
import { countOf } from '../../shared/overflowText';
import { appsForStudioPage, testedWithApps } from '../../shared/mcpTestTally';
import { PRODUCT_CARDS } from '../content/productCards';
import FeatureCard, { FEATURE_CARD_SIZES, featureCardAsset, FeatureCardText } from '../components/FeatureCard';
import { featureCardColours, PAGE_PRODUCT } from '../components/cardColours';
import RequestDemoCard from '../components/RequestDemoCard';
import { DataSourceSection, PageHero } from '../components/FeaturePageSections';

/**
 * CIV-4301: the product pages for Live and Studio (Ryan, 2026-12-05: "build product pages for Live and Studio now"),
 * each shown wherever its product shows and opened from the footer's Product column. Laid out like For Planners and For
 * Researchers from the same shared parts: the hero, feature cards in the frequency tints with alternating sides, "Where
 * the Data Comes From" and the shared Request a demo card. Live's words are LIVE_PRODUCT_COPY, approved by Ryan; Studio's
 * are STUDIO_PRODUCT_COPY, Editorial's on CIV-4304 (its demo line too), with the vehicle-count tool's heading PAGE_NAMES.studioVehicles,
 * "Fleet" (Editorial's pick, CIV-4287). CIV-4543: the hosted MCP's page is the third, in AI_ASSISTANT_COPY's words
 * (mcpProductCopy); its coverage counts and tested apps come from their shared sources. Its Ask and What You Can Ask
 * cards have real map pictures (scripts/planner-pictures/capture.mts); every other card keeps the empty picture area until it
 * has its own.
 */
/** `closing`: a card shown last, just above the demo card (CIV-5692: the MCP page's Tested With). */
type ProductCopy = { intro: string; cards: readonly FeatureCardCopy[]; closing?: FeatureCardCopy | null; demo: string };

/** CIV-4220, CIV-4287: an AI app is named only once it qualifies (appsForStudioPage); with none, the card stays off. */
function mcpCopy(): ProductCopy {
  const coverage = AI_ASSISTANT_COPY.coverage(coverageAgenciesText(), countOf(redistributionExcludedSlugs().length, 'agency', 'agencies'));
  const testedApps = appsForStudioPage();
  const tested = testedApps.length ? AI_ASSISTANT_COPY.tested(testedApps.map(a => ({ app: a.app, questions: countOf(a.questions, 'question') }))) : null;
  // CIV-5376: on the dev server, the "Tested with" mock stands in until an app qualifies.
  const withApps = MCP_TESTED_WITH_ENABLED && !tested ? testedWithApps() : [];
  return mcpProductCopy(coverage, tested ?? (withApps.length ? AI_ASSISTANT_COPY.testedWith(withApps) : null));
}

/** CIV-4543: the MCP cards with a real map picture, by title (the card's words are AI_ASSISTANT_COPY's). */
const MCP_PICTURES: ReadonlyMap<string, string> = new Map((PAGE_CARDS.mcp as readonly PageCard[]).filter(c => c.picture).map(c => [cardWords(c).title, featureCardAsset(c.picture!)]));

const PRODUCTS = {
  // CIV-5327: each page's cards are the feature inventory's list for it (PAGE_CARDS), never a list of its own.
  live: { copy: (): ProductCopy => ({ ...LIVE_PRODUCT_COPY, cards: PAGE_CARDS.live.map(cardWords) }) },
  studio: { copy: (): ProductCopy => ({ ...STUDIO_PRODUCT_COPY, cards: PAGE_CARDS.studio.map(cardWords) }) },
  mcp: { copy: mcpCopy },
} as const;

/** CIV-4543 (Editorial): Studio's AI card links to the MCP's page, where that page shows (FEATURES.aiAssistant). */
const cardLink = (card: FeatureCardCopy, product: keyof typeof PRODUCTS) =>
  FEATURES.aiAssistant && card === STUDIO_PRODUCT_COPY.cards.ai ? FEATURE_ROUTES.mcpProduct
    // CIV-5327 (manager, 2026-12-12): Studio's Live card is Live's own "How a Route Did This Week", linking to Live's page.
    : FEATURES.live && card === LIVE_PRODUCT_COPY.cards.week && product === 'studio' ? FEATURE_ROUTES.liveProduct : null;

export default function ProductPage({ product }: { product: keyof typeof PRODUCTS }) {
  const { copy: getCopy } = PRODUCTS[product];
  // CIV-5224: the title and subheading are the product's card content, the same entry About's card reads.
  const { title, line } = PRODUCT_CARDS[product];
  const copy = getCopy();
  const tiers = useHeadwayTiers();
  const shown = copy.closing ? [...copy.cards, copy.closing] : copy.cards;
  const colours = featureCardColours(tiers, [...shown.map(() => false), false], PAGE_PRODUCT[product]);
  const card = (c: FeatureCardCopy, i: number) => {
    const href = cardLink(c, product);
    return (
      <FeatureCard key={c.title} title={c.title} color={colours[i]} picture={product === 'mcp' ? MCP_PICTURES.get(c.title) ?? null : null} flip={i % 2 === 1}>
        <FeatureCardText {...c} />
        {href && <ArrowLink href={href}>{AI_ASSISTANT_COPY.aboutCard.link}</ArrowLink>}
      </FeatureCard>
    );
  };
  return (
    <PageShell variant="wide">
      <PageHero title={title} subtitle={line} intro={copy.intro} />
      <div className={`${FEATURE_CARD_SIZES.full.list} py-16 sm:py-20`}>
        {copy.cards.map(card)}
      </div>
      <DataSourceSection />
      {/* CIV-5692: the closing card sits just above the demo card, in the same list spacing. */}
      <div className={`${FEATURE_CARD_SIZES.full.list} pb-16 sm:pb-20`}>
        {copy.closing && card(copy.closing, copy.cards.length)}
        <RequestDemoCard color={colours[shown.length]} text={copy.demo} flip={shown.length % 2 === 1} />
      </div>
    </PageShell>
  );
}
