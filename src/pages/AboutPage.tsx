import { useEffect, useRef, useState } from 'react';
import Card, { CARD_TITLE } from '../components/ui/Card';
import ResearchTile, { RESEARCH_ROW_COLUMNS } from '../components/ResearchTile';
import { Clock, MapPin, Repeat } from 'lucide-react';
import { FEATURE_ROUTES, FEATURES } from '../../shared/config';
import PageShell from '../components/ui/PageShell';
import ArrowLink from '../components/ui/ArrowLink';
import AppLink from '../components/ui/AppLink';
import { PageHero } from '../components/FeaturePageSections';
import { newestResearch, showResearchLinks } from '../data/research';
import { useHeadwayTiers } from '../hooks/useHeadwayTiers';
import { DOCS_PATH } from '../../shared/pagePaths';
import { aboutProductsHeading, ABOUT_BORDERS_CARD, ABOUT_COMPARE_CARD, MAP_LINK, ABOUT_CLOSER_HEADING, ABOUT_HEADLINE, ABOUT_INTRO, ABOUT_QUESTIONS, ABOUT_RESEARCH_HEADING, AI_ASSISTANT_COPY, ATLAS_INTRO_TEXT, READ_HOW_ATLAS_WORKS, EXPLORE_RESEARCH_LABEL, TRY_IT_LABEL, WHAT_ATLAS_SHOWS_LABEL } from '../../shared/noticeCopy';
import { COMPARE_PATH, HOME_PATH } from '../../shared/rules/paths';
import { PHONE_MEDIA_QUERY, phoneModeFlags, useMediaQuery } from '../hooks/useMediaQuery';
import FeatureCard, { FEATURE_CARD_SIZES, featureCardAsset } from '../components/FeatureCard';
import { featureCardColours, productCardColours, productColour, questionCardColours } from '../components/cardColours';
import { PRODUCT_CARDS, productCardPicture } from '../content/productCards';
import { PAGE_CARD_SIZE } from '../../shared/featureInventory';

/** "Explore our research" (Ryan) shows the newest research, so a new page appears here without editing this one (CIV-1205). */
const KEEP_LOOKING_COUNT = 3;

/** The stories sit slightly tilted, like stickers (CIV-1206 D); each straightens on hover or keyboard focus. */
const STORY_TILT = [-1.5, 1, -0.75];

/** Where / When / How often, each on a pale tint of one frequency colour with its icon in that colour (CIV-1206 D). Words: ABOUT_QUESTIONS. */
const QUESTION_ICONS = [MapPin, Clock, Repeat];
const QUESTIONS = ABOUT_QUESTIONS.map((q, i) => ({ ...q, Icon: QUESTION_ICONS[i] }));

/**
 * CIV-5108 (Ryan: "thought we were gonna put some product/feature cards above the xplore our reserach", and of the Where /
 * When / How often cards: "This here is weak ngl"): what Atlas is, as one card per product with a real picture of it and a
 * link, in place of those cards and of the AI assistant card below the research. Words from Editorial (CIV-4304).
 * CIV-5207: each is the shared feature card, never a copy of it. CIV-5224 (Ryan picked 1, "Mini", four across): the
 * cards' Mini size; their words, pictures and links are PRODUCT_CARDS (featureCardSizes-5224 checks). They show where two or
 * more products do (FEATURES): the public site, with only the map, keeps Where / When / How often and the AI card until then.
 */
// CIV-5327/CIV-5116: About's card size and picture choice come from the shared feature file, never typed here.
const ABOUT_CARDS = PAGE_CARD_SIZE.about;
const PRODUCT_SIZE = ABOUT_CARDS.size;
const MIN_PRODUCT_CARDS = 2;

/** True while the box is wider inside than out: only then is the story row a scroller worth a keyboard stop. */
function useOverflows<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Wider screens show the row unscrolled (overflow visible), where the tilted tiles' corners alone would count as overflow.
    const check = () => setOverflows(getComputedStyle(el).overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1);
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, overflows };
}

export default function AboutPage() {
  const tiers = useHeadwayTiers();
  const stories = useOverflows<HTMLDivElement>();
  const productKeys = (Object.keys(PRODUCT_CARDS) as (keyof typeof PRODUCT_CARDS)[]).filter(k => PRODUCT_CARDS[k].show);
  const products = productKeys.map(k => PRODUCT_CARDS[k]);
  const productColours = productCardColours(tiers, productKeys);
  const productCards = products.length >= MIN_PRODUCT_CARDS;
  // CIV-6351: the Compare card shows where Compare does, on Compare's own phone check.
  const compareCard = phoneModeFlags(useMediaQuery(PHONE_MEDIA_QUERY)).compareMode;
  // CIV-6351 / CIV-6353: the big feature cards under the question cards, in page order from the map's pastel (rule 3). The
  // pictures are the planners and researchers pages' own (agency borders: three agencies on one map; Compare: two maps).
  const bigCards = [
    { ...ABOUT_BORDERS_CARD, picture: 'card-agency', href: HOME_PATH, link: MAP_LINK },
    ...(compareCard ? [{ ...ABOUT_COMPARE_CARD, picture: 'card-compare', href: COMPARE_PATH, link: TRY_IT_LABEL }] : []),
  ];
  const bigColours = featureCardColours(tiers, bigCards.map(() => false), 'map');
  return (
    <PageShell variant="wide">

        {/* The headline beside a picture of the map (CIV-1206 D, Ryan: "a picture of the Atlas map beside the headline"):
            Toronto's routes in their frequency colours, without the base map's street names. */}
        <PageHero
          title={ABOUT_HEADLINE}
          intro={ABOUT_INTRO}
          picture="/assets/about/atlas-routes-toronto"
          actions={showResearchLinks() && <AppLink to={FEATURE_ROUTES.research} className="inline-flex h-11 items-center rounded-full border border-[var(--border-primary)] px-5 text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)]">{EXPLORE_RESEARCH_LABEL}</AppLink>}
        />

        {productCards ? <section className="py-16 sm:py-20" aria-labelledby="products-heading">
          <h2 id="products-heading" className="max-w-2xl text-balance text-3xl font-black tracking-tight sm:text-4xl">{aboutProductsHeading(products.length)}</h2>
          <div data-product-row className={`mt-10 ${FEATURE_CARD_SIZES[PRODUCT_SIZE].list}`}>
            {products.map(({ title, cardTitle, line, link, href, ...card }, i) => (
              <FeatureCard key={title} title={cardTitle} color={productColours[i]} picture={productCardPicture(card, ABOUT_CARDS)} picturePhone={false} size={PRODUCT_SIZE} flip={i % 2 === 1}>
                <p>{line}</p>
                <ArrowLink href={href}>{link}</ArrowLink>
              </FeatureCard>
            ))}
          </div>
        </section> : <section className="py-16 sm:py-20" aria-label={WHAT_ATLAS_SHOWS_LABEL}>
          <h2 id="questions-heading" className="max-w-2xl text-balance text-3xl font-black tracking-tight sm:text-4xl">Understand the network beyond the route map.</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-3">
            {QUESTIONS.map(({ title, body, Icon }, i) => {
              // CIV-1789 (Ryan's pick): three frequency colours in order, as on the planners cards.
              const color = questionCardColours(tiers)[i];
              return (
                <Card key={title} tone={{ tint: color }} padding="regular">
                  <Icon className="h-9 w-9" strokeWidth={2.25} style={{ color }} aria-hidden="true" />
                  <h3 className={`mt-4 ${CARD_TITLE}`}>{title}</h3>
                  <p className="mt-2 text-base leading-7 text-[var(--text-secondary)]">{body}</p>
                </Card>
              );
            })}
          </div>
          <div data-about-big-cards className={`mt-5 ${FEATURE_CARD_SIZES.full.list}`}>
            {bigCards.map(({ title, body, picture, href, link }, i) => (
              <FeatureCard key={title} title={title} color={bigColours[i]} picture={featureCardAsset(picture)} flip={i % 2 === 1}>
                <p>{body}</p>
                <ArrowLink href={href}>{link}</ArrowLink>
              </FeatureCard>
            ))}
          </div>
        </section>}

        {/* Ryan (2026-12-10, picked 1): "explore our research should be below a couple feature cards": the research row sits
            below the three feature cards, above the MCP card; the hero's "Explore our research" button stays. */}
        {/* CIV-5082: with every story back in drafts, there is no row to show. */}
        {showResearchLinks() && <section className="pb-16 sm:pb-20">
          <h2 id="research-heading" className="text-3xl font-black tracking-tight sm:text-4xl">{ABOUT_RESEARCH_HEADING}</h2>
          {/* Phones: one row to swipe, the next story peeking at the edge and each snapping into place (Ryan: "a carousel").
              While it scrolls it is a keyboard stop, so the arrow keys move it; wider screens show the stories three across.
              The row, not the section, is the landmark named by the heading, so it is announced once. */}
          <div
            ref={stories.ref}
            role="region"
            aria-labelledby="research-heading"
            tabIndex={stories.overflows ? 0 : undefined}
            className={`-mx-6 mt-10 flex snap-x snap-mandatory scroll-px-6 gap-5 overflow-x-auto px-6 py-3 [scrollbar-width:none] focus-visible:outline-2 focus-visible:outline-[var(--accent)] sm:mx-0 sm:grid ${RESEARCH_ROW_COLUMNS} sm:overflow-visible sm:px-0 sm:py-0`}
          >
            {newestResearch(KEEP_LOOKING_COUNT).map((entry, i) => (
              <div key={entry.href} className="flex w-[80%] shrink-0 snap-start sm:w-auto">
                <ResearchTile entry={entry} tilt={STORY_TILT[i % STORY_TILT.length]} />
              </div>
            ))}
          </div>
        </section>}

        {/* CIV-3254 (Ryan, 2026-11-28: "keep the card the same visibility as the feature"): the AI assistant card shows only
            where its page does, on the one switch FEATURES.aiAssistant. */}
        {!productCards && FEATURES.aiAssistant && <section className="pb-16 sm:pb-20">
          <FeatureCard title={AI_ASSISTANT_COPY.aboutCard.title} color={productColour(tiers, 'mcp')} picture={null}>
            <p>{AI_ASSISTANT_COPY.aboutCard.text}</p>
            <ArrowLink href={FEATURE_ROUTES.mcpProduct}>{AI_ASSISTANT_COPY.aboutCard.link}</ArrowLink>
          </FeatureCard>
        </section>}

        <section className="grid gap-10 py-16 sm:py-20 lg:grid-cols-[0.75fr_1.25fr] lg:gap-20">
          <h2 className="max-w-xs text-2xl font-black tracking-tight">{ABOUT_CLOSER_HEADING}</h2>
          <div className="space-y-5 text-base leading-7 text-[var(--text-muted)]">
            <p>{ATLAS_INTRO_TEXT}</p>
            <ArrowLink href={DOCS_PATH}>{READ_HOW_ATLAS_WORKS}</ArrowLink>
          </div>
        </section>

    </PageShell>
  );
}
