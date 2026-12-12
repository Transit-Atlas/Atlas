import { useEffect, useRef, useState } from 'react';
import Card, { CARD_TITLE } from '../components/ui/Card';
import ResearchTile, { RESEARCH_ROW_COLUMNS } from '../components/ResearchTile';
import { Clock, MapPin, Repeat } from 'lucide-react';
import { FEATURE_ROUTES, FEATURES } from '../../shared/config';
import { ATLAS_MODE } from '../../shared/rules/flags';
import PageShell from '../components/ui/PageShell';
import ArrowLink from '../components/ui/ArrowLink';
import AppLink from '../components/ui/AppLink';
import { PageHero } from '../components/FeaturePageSections';
import { newestResearch } from '../data/research';
import { useHeadwayTiers } from '../hooks/useHeadwayTiers';
import { DOCS_PATH } from '../../shared/pagePaths';
import { aboutProductsHeading, ABOUT_CLOSER_HEADING, ABOUT_HEADLINE, ABOUT_QUESTIONS, ABOUT_RESEARCH_HEADING, AI_ASSISTANT_COPY, ATLAS_INTRO_TEXT, ATLAS_MAP_SUMMARY, READ_HOW_ATLAS_WORKS, EXPLORE_RESEARCH_LABEL, WHAT_ATLAS_SHOWS_LABEL } from '../../shared/noticeCopy';
import FeatureCard, { FEATURE_CARD_SIZES, featureCardColours, type FeatureCardSize } from '../components/FeatureCard';
import { PRODUCT_CARD_KIND, PRODUCT_CARDS } from '../content/productCards';

/** "Explore our research" (Ryan) shows the newest research, so a new page appears here without editing this one (CIV-1205). */
const KEEP_LOOKING_COUNT = 3;

/** The stories sit slightly tilted, like stickers (CIV-1206 D); each straightens on hover or keyboard focus. */
const STORY_TILT = [-1.5, 1, -0.75];
/** Which frequency colour each of Where / When / How often takes (CIV-1789): the first, third and fourth tiers. */
const QUESTION_TIERS = [0, 2, 3];

/** Where / When / How often, each on a pale tint of one frequency colour with its icon in that colour (CIV-1206 D). Words: ABOUT_QUESTIONS. */
const QUESTION_ICONS = [MapPin, Clock, Repeat];
const QUESTIONS = ABOUT_QUESTIONS.map((q, i) => ({ ...q, Icon: QUESTION_ICONS[i] }));

/**
 * CIV-5108 (Ryan: "thought we were gonna put some product/feature cards above the xplore our reserach", and of the Where /
 * When / How often cards: "This here is weak ngl"): what Atlas is, as one card per product with a real picture of it and a
 * link, in place of those cards. A dev-only trial on ?productCards until Ryan picks it; words from Editorial (CIV-4304). The
 * hero clip (CIV-5109) is parked and off this trial.
 * CIV-5207 (Ryan, on the card sizes: "Holy up  these pics are not the same size as the product pahe cards", "I meant
 * cards"): each product is the product pages' own card (FeatureCard), at their size, never a copy of it
 * (aboutProductCards-5207 checks).
 */
const productCardsTrial = (): FeatureCardSize | null => {
  if (ATLAS_MODE !== 'dev' || typeof location === 'undefined') return null;
  // A dev-only trial switch, not a map link key (urlSchema), so it is read here and never written. CIV-5224: its value is
  // the card's named size (?productCards=compact, =full); Mini, the four-across trial, when it names none.
  const params = new URLSearchParams(location.search);
  if (!params.has('productCards')) return null;
  const size = params.get('productCards');
  return size && size in FEATURE_CARD_SIZES ? size as FeatureCardSize : 'mini';
};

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
  const productCards = productCardsTrial();
  const products = Object.values(PRODUCT_CARDS).filter(c => c.show);
  const productColours = featureCardColours(tiers, products.map(() => false));
  return (
    <PageShell variant="wide">

        {/* The headline beside a picture of the map (CIV-1206 D, Ryan: "a picture of the Atlas map beside the headline"):
            Toronto's routes in their frequency colours, without the base map's street names. */}
        <PageHero
          title={ABOUT_HEADLINE}
          intro={ATLAS_MAP_SUMMARY}
          picture="/assets/about/atlas-routes-toronto"
          actions={FEATURES.researchApps && <AppLink to={FEATURE_ROUTES.research} className="inline-flex h-11 items-center rounded-full border border-[var(--border-primary)] px-5 text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)]">{EXPLORE_RESEARCH_LABEL}</AppLink>}
        />

        {productCards ? <section className="py-16 sm:py-20" aria-labelledby="products-heading">
          <h2 id="products-heading" className="max-w-2xl text-balance text-3xl font-black tracking-tight sm:text-4xl">{aboutProductsHeading(products.length)}</h2>
          <div className={`mt-10 ${FEATURE_CARD_SIZES[productCards].list}`}>
            {products.map(({ title, line, link, href, picture }, i) => productCards === 'compact'
              // CIV-5224: Compact is the research tile itself, as the research row draws it.
              ? <ResearchTile key={title} entry={{ href, kind: PRODUCT_CARD_KIND, title, body: line, linkText: link, picture: `${picture}-desktop`, pictureExt: 'webp' }} />
              : (
                <FeatureCard key={title} title={title} color={productColours[i]} picture={picture} size={productCards} flip={i % 2 === 1}>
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
              const color = tiers[QUESTION_TIERS[i]].color;
              return (
                <Card key={title} tone={{ tint: color }} padding="regular">
                  <Icon className="h-9 w-9" strokeWidth={2.25} style={{ color }} aria-hidden="true" />
                  <h3 className={`mt-4 ${CARD_TITLE}`}>{title}</h3>
                  <p className="mt-2 text-base leading-7 text-[var(--text-secondary)]">{body}</p>
                </Card>
              );
            })}
          </div>
        </section>}

        {/* Ryan (2026-12-10, picked 1): "explore our research should be below a couple feature cards": the research row sits
            below the three feature cards, above the MCP card; the hero's "Explore our research" button stays. */}
        {/* CIV-5082: with every story back in drafts, there is no row to show. */}
        {FEATURES.researchApps && newestResearch(KEEP_LOOKING_COUNT).length > 0 && <section className="pb-16 sm:pb-20">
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
          <FeatureCard title={AI_ASSISTANT_COPY.aboutCard.title} color={tiers[1].color} picture={null}>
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
