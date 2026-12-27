import React from 'react';
import { SIDEBAR_CARD_SURFACE } from '../../../styles';

export const CARD_EYEBROW = 'text-xs font-bold text-[var(--text-muted)] leading-tight mb-0.5';
export const CARD_TITLE = 'text-sm font-black text-[var(--text-primary)] leading-tight';
export const CARD_LIST_ROUTE = 'text-xs font-bold text-[var(--text-primary)] leading-snug';

/** A card row whose words go on a line of their own, at the right, where they don't fit beside the name (CIV-3040; the stop card's summary rows too, CIV-7526). */
export const CARD_ROW_WRAPS = 'flex-wrap gap-y-0.5';
/** The words' side of such a row. */
export const CARD_WRAPPED_WORDS = 'ml-auto';
/** A form question or field label in a card: medium weight, between the bold title and the regular choices under it. */
export const CARD_FIELD_LABEL = 'text-xs font-medium text-[var(--text-muted)] leading-snug';
/** A choice's text in a card form: the size of CARD_LIST_ROUTE at regular weight, so a list of choices does not all stand out. */
export const CARD_CHOICE_TEXT = 'text-xs font-normal text-[var(--text-primary)] leading-snug';
/** A list card's header block (agency card, History's agency view): one divider under it. */
export const CARD_HEADER_BLOCK = 'shrink-0 px-4 pt-4 pb-3 border-b border-[var(--border-primary)]';
/** The same header spacing for a card that is only a header (no divider sitting on the card's own edge). */
export const CARD_HEADER_ONLY = 'shrink-0 px-4 pt-4 pb-3';
/** The route card's scrolling body on desktop (the map's route card and History's route view). */
export const SIDEBAR_CARD_BODY = `relative flex-1 min-h-0 ${SIDEBAR_CARD_SURFACE} px-4 pt-4 pb-2 overflow-y-auto overflow-x-hidden custom-scrollbar`;
/** The line under a card title ("Atlanta · 102 routes · 2013–2026"). */
export const CARD_SUMMARY = 'text-xs font-medium text-[var(--text-dim)] mt-1 leading-snug';

/** A card's body paragraph: a short muted sentence under a section label (the on-demand zone card's sections). */
export const CARD_BODY_TEXT = 'text-xs leading-relaxed text-[var(--text-muted)] mt-1';

/** A card body paragraph (CARD_BODY_TEXT). Extra classes from the caller go after the shared ones. */
export function CardBodyText({ className = '', ...rest }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={`${CARD_BODY_TEXT} ${className}`.trim()} {...rest} />;
}

/** A card callout box's surface: the inset, rounded, outlined block used for summaries and grouped
 *  options inside a card. CARD_CALLOUT adds the standard padding; use the surface alone only where a
 *  block needs its own padding (the report form's checkbox group). */
export const CARD_CALLOUT_SURFACE = 'rounded-xl border border-[var(--border-primary)] bg-[var(--bg-app)]';
export const CARD_CALLOUT = `${CARD_CALLOUT_SURFACE} px-3 py-2.5`;

/** A callout's headline and its plain lines under it: one style for every callout (Compare, History) (CIV-971). */
export const CARD_CALLOUT_HEADLINE = 'text-xs font-bold leading-tight text-[var(--text-primary)]';
export const CARD_CALLOUT_TEXT = 'text-xs text-[var(--text-muted)] mt-0.5';
/** A tinted callout's headline, in its tone's text colour. */
export const CARD_CALLOUT_HEADLINE_TONE = {
  negative: 'text-xs font-bold leading-tight text-[var(--status-negative-text)]',
  positive: 'text-xs font-bold leading-tight text-[var(--status-positive-text)]',
} as const;

/** The tinted callouts (History's better or worse summary): the status tint in place of the outline. */
const CARD_CALLOUT_TONE = {
  neutral: CARD_CALLOUT,
  negative: 'rounded-xl px-3 py-2.5 bg-[var(--status-negative-bg)]',
  positive: 'rounded-xl px-3 py-2.5 bg-[var(--status-positive-bg)]',
} as const;

/** A callout box inside a card (Compare's summary, History's trip time and change summary). Spacing and text styles come from the caller. */
export function CardCallout({ tone = 'neutral', className = '', ...rest }: React.HTMLAttributes<HTMLDivElement> & { tone?: keyof typeof CARD_CALLOUT_TONE }) {
  return <div className={`${CARD_CALLOUT_TONE[tone]} ${className}`.trim()} {...rest} />;
}
