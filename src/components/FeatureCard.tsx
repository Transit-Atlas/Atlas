import type { ReactNode } from 'react';
import Card, { CARD_TITLE, cardTint } from './ui/Card';
import Tag from './ui/Tag';
import ChatExchange from './ui/ChatExchange';
import { BETA_TAG } from '../../shared/siteMode';
import type { FeatureCardCopy } from '../../shared/noticeCopy';
import { RESEARCH_ROW_COLUMNS } from './ResearchTile';

/** @public The card tint, under its older name (CIV-1789: it lives in the base Card). Kept while open branches
 * (civ-1709, civ-1721, civ-1768) still import it from here; remove once they merge. */
export const featureTint = cardTint;

/**
 * CIV-5224 (Ryan picked 1 on CIV-5108: one card, "multiple sizes … but pull from the same info/code/editorial"; then "We could
 * even have "Full", "Compact" and Mini - i would call [the] ones u showed me that were 4 across minis"; and of the research
 * cards, "Then these would rlly be "compact" size cards wouldnt they", "like as they exist today"): the feature card's named
 * sizes, the one source for every page's card size. Full: the product pages' card, one per row, text beside the picture.
 * Compact: the research tile itself (ResearchTile), as it is today, three across. Mini: four across, a small picture on top. A page picks a size by name and never types a card size of its own (featureCardSizes-5224 checks).
 */
export const FEATURE_CARD_SIZES = {
  full: { list: 'grid gap-5', card: 'grid gap-8 lg:items-start lg:gap-10', padding: 'roomy', picture: 'block aspect-[4/3] w-full rounded-xl border border-[var(--border-primary)] object-cover', body: '' },
  // Compact is drawn by ResearchTile, not by FeatureCard; only its row lives here.
  // auto-rows-fr: a card alone on its row keeps the others' height.
  compact: { list: `grid auto-rows-fr gap-5 ${RESEARCH_ROW_COLUMNS}` },
  // min-w-0: a long word wraps inside its card instead of widening the column, so all four always fit the row.
  mini: { list: 'grid gap-5 sm:grid-cols-2 lg:grid-cols-4', card: 'flex min-w-0 flex-col', padding: 'regular', picture: 'mb-5 block aspect-[4/3] w-full rounded-xl border border-[var(--border-primary)] object-cover object-top', body: 'flex flex-1 flex-col' },
} as const;
export type FeatureCardSize = keyof typeof FEATURE_CARD_SIZES;
/** The sizes FeatureCard draws itself (Compact is ResearchTile). */
type DrawnSize = Exclude<FeatureCardSize, 'compact'>;

/** A picture in the feature cards' folder (CIV-1801: one helper for the planners and researchers pages). */
export const featureCardAsset = (name: string) => `/assets/planners/${name}`;

/** CIV-1873: a card with no picture keeps the picture's place, an empty grey area of the same shape, so every card is one size. Desktop only: on phones the picture sits under the text and an empty one would only add height. */
const EMPTY_PICTURE = 'hidden aspect-[4/3] w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-stat)] lg:block';

/**
 * A feature card's picture (CIV-1701): a faded real map with the card's own app control, 4:3 so the cards line up, in a
 * light and a dark version, and a smaller version for phones so the control's rows still read. `base` is the path
 * without its ending: `${base}-desktop-light.webp`, `${base}-phone-dark.webp` and so on (scripts/planner-pictures/capture.mts).
 */
export function FeatureCardPicture({ base, size = 'full' }: { base: string; size?: DrawnSize }) {
  return (
    <>
      {(['light', 'dark'] as const).map(theme => (
        <picture key={theme} className={`block ${theme === 'light' ? 'theme-light-only' : 'theme-dark-only'}`}>
          <source media="(max-width: 639px)" srcSet={`${base}-phone-${theme}.webp`} />
          <img src={`${base}-desktop-${theme}.webp`} alt="" className={FEATURE_CARD_SIZES[size].picture} />
        </picture>
      ))}
    </>
  );
}

/**
 * The one feature card (CIV-1754): a tinted card, its heading and text beside its picture, stacked on phones with the
 * picture under the text. Made for the For Transit Planners page (CIV-1320) and shared by the Request a demo card
 * (CIV-1706). In a run of cards the picture side alternates on desktop, right then left (Ryan, 2026-11-16): the page
 * passes `flip` on every second card. A card with no picture keeps the picture's place as an empty grey area on desktop, so every card is
 * the same size (CIV-1873, Ryan: "all the cards should be the same size"; this reverses CIV-1709's full-width text). A card for a tool still in beta passes `beta`: the shared
 * "Beta" tag sits beside its title, outside the heading, so the heading still reads only the title (CIV-1793).
 */
export default function FeatureCard({ title, color, picture, size = 'full', flip = false, beta = false, children }: {
  title: string;
  color: string;
  /** The picture's path without its ending (FeatureCardPicture), or null for a card with no picture yet. */
  picture: string | null;
  /** Its named size (FEATURE_CARD_SIZES); the product pages' Full by default. */
  size?: DrawnSize;
  /** Picture on the left on desktop (Full only). */
  flip?: boolean;
  /** Shows the "Beta" tag beside the title. */
  beta?: boolean;
  children: ReactNode;
}) {
  const heading = beta
    ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className={CARD_TITLE}>{title}</h2><Tag tone="accent" className="text-xs">{BETA_TAG}</Tag></div>
    : <h2 className={CARD_TITLE}>{title}</h2>;
  const shape = FEATURE_CARD_SIZES[size];
  if (size === 'mini') {
    // Mini: the picture on top, then the words; the link sits at the bottom so links line up across a row.
    return (
      <Card as="section" tone={{ tint: color }} padding={shape.padding} className={shape.card} data-card-size={size}>
        {picture ? <FeatureCardPicture base={picture} size={size} /> : null}
        <div className={shape.body}>
          {heading}
          <div className="mt-2 flex flex-1 flex-col gap-3 text-base leading-7 text-[var(--text-muted)] [&>:last-child]:mt-auto">{children}</div>
        </div>
      </Card>
    );
  }
  return (
    <Card
      as="section"
      tone={{ tint: color }}
      padding={shape.padding}
      className={`${shape.card} ${flip ? 'lg:grid-cols-[1.1fr_0.9fr]' : 'lg:grid-cols-[0.9fr_1.1fr]'}`}
      data-card-size={size}
      data-picture-side={flip ? 'left' : 'right'}
    >
      <div className={flip ? 'lg:order-2' : undefined}>
        {heading}
        <div className="mt-3 space-y-3 text-base leading-7 text-[var(--text-muted)]">{children}</div>
      </div>
      <div className={flip ? 'lg:order-1' : undefined}>{picture ? <FeatureCardPicture base={picture} /> : <div className={EMPTY_PICTURE} aria-hidden="true" data-empty-picture />}</div>
    </Card>
  );
}

/**
 * CIV-1873: the colour of each card in page order. Built features take the frequency tints in order (best first, never the
 * Infrequent grey); a Beta card, not built yet, takes that one grey. The Request a demo card, last, takes the next tint.
 * `tiers` is useHeadwayTiers(), so both pages and every colour-vision setting agree.
 */
export function featureCardColours(tiers: ReadonlyArray<{ color: string }>, beta: readonly boolean[]): string[] {
  const grey = tiers[tiers.length - 1].color;
  const tints = tiers.length - 1;
  let built = 0;
  return beta.map(isBeta => (isBeta ? grey : tiers[built++ % tints].color));
}

/**
 * CIV-5489 follow-up (Ryan picked 1: Map and Live "look the same"): the home page's product cards take frequency tints spread
 * across the scale, never two neighbours (the two greens read alike as pale tints): best, middle, worst, then between, from the
 * same tier palette (never a typed colour), and never the Infrequent grey.
 */
export function spreadCardColours(tiers: ReadonlyArray<{ color: string }>, count: number): string[] {
  const tints = tiers.length - 1;
  const order = [0, Math.floor(tints / 2), tints - 1, tints - 2, 1].filter((v, i, a) => v >= 0 && a.indexOf(v) === i);
  return Array.from({ length: count }, (_, i) => tiers[order[i % order.length]].color);
}

/**
 * A card's text with its `emphasis` word in italics (CIV-4287: Ryan's own card text italicises "existing"), then its real
 * question and answer where it has one (CIV-5712: shown as asked; text that is only the answer isn't repeated above it).
 */
export function FeatureCardText({ text, emphasis, exchange }: FeatureCardCopy) {
  const at = emphasis ? text.indexOf(emphasis) : -1;
  const words = !emphasis || at < 0 ? <p>{text}</p> : <p>{text.slice(0, at)}<em>{emphasis}</em>{text.slice(at + emphasis.length)}</p>;
  if (!exchange) return words;
  return <>{text !== exchange.answer && words}<ChatExchange {...exchange} /></>;
}
