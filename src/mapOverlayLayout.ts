import type { CSSProperties } from 'react';

/**
 * The map's fixed overlays, placed against each other in one table (CIV-1136, from CIV-1011 #12): the bottom-edge rows
 * from the edge up, the side insets, and the slot each overlay sits in. Every slot below is built from these, so moving
 * a row moves every overlay that sits on or above it. scripts/audit/check-overlay-overlap.mjs measures the slots at 360, 390,
 * 768, 1024 and 1280 in each map mode and fails on any overlap; each overlay carries `data-map-overlay="<name>"` for it.
 *
 * Tailwind reads class names from the source, so every class here is written out whole, never pieced together.
 */
export const MAP_OVERLAY_ROWS = {
  /** The bottom edge: the footer pills, the map controls. Every edge is the same 1.5rem (6) inset. */
  edge: 'bottom-6',
  /** sm and up: one row above the footer, however far its pills wrap (the map key): its measured height, one row (2rem)
   *  until measured (CIV-1136). */
  aboveFooter: 'sm:bottom-[calc(2rem+var(--map-footer-h,2rem))]',
  /** Phones: the row above the footer pills (the loading and count pills). It steps up by --map-credit-extra where large text
   *  makes the credit take more than one row (absent otherwise; CIV-7391), and so does everything above it. */
  phoneCounts: 'max-sm:bottom-[calc(4rem+var(--map-credit-extra,0px))]',
  /** Phones: the row above the counts (the map key). */
  phoneAboveCounts: 'max-sm:bottom-[calc(6.5rem+var(--map-credit-extra,0px))]',
  /** The notice pill, one row above the footer: phones above the counts, sm and up above the footer's measured height;
   *  above the map key too when the key shows (--map-key-h, 0 without it; CIV-1136). */
  notice: 'bottom-[calc(6.5rem+var(--map-credit-extra,0px)+var(--map-key-h,0px))] sm:bottom-[calc(2rem+var(--map-footer-h,2rem)+var(--map-key-h,0px))]',
  /** The notice pill one row higher still (and the update banner, so the two never meet). */
  noticeRaised: 'bottom-[calc(9rem+var(--map-credit-extra,0px)+var(--map-key-h,0px))] sm:bottom-[calc(4.5rem+var(--map-footer-h,2rem)+var(--map-key-h,0px))]',
  /** sm and up: a prompt (MAP_PROMPT_SLOT) takes the row just above the footer, so the notice pills step up one row while
   *  one shows (html[data-consent-prompt], from usePromptFlag; #1887). */
  noticeUnderPrompt: 'sm:[html[data-consent-prompt]_&]:bottom-[calc(4.5rem+var(--map-footer-h,2rem)+var(--map-key-h,0px))]',
  noticeRaisedUnderPrompt: 'sm:[html[data-consent-prompt]_&]:bottom-[calc(7rem+var(--map-footer-h,2rem)+var(--map-key-h,0px))]',
  /** App-level status pills, just inside the bottom edge. */
  status: 'bottom-5',
} as const;

/** The side insets. */
export const MAP_OVERLAY_EDGES = {
  left: 'left-6',
  phoneLeft: 'max-sm:left-6',
  /** The footer row stops short of the map controls. */
  footerRight: 'right-14',
  /** History's year scrubber, in the bottom-right corner beside the controls. */
  scrubberRight: 'right-14',
  /** Compare (sm and up): the footer row stops the same 1.5rem short of the divider, 2px right of centre (CIV-1137). */
  compareFooterRight: 'right-[calc(50%+2px+1.5rem)]',
  controlsRight: 'right-3 max-sm:right-6',
  /** The notice pill stays clear of the controls (and, on sm and up, of the counts). */
  noticeSides: 'left-6 right-24 sm:right-56',
} as const;

const R = MAP_OVERLAY_ROWS, E = MAP_OVERLAY_EDGES;

/**
 * The measured sizes the rows read, published on the page root so every overlay can read them, inside the map or not
 * (History and the update banner sit outside the map app): the footer row's height, and the map key's height plus its
 * gap (absent without a key), how far the top bar's buttons run below its first row where they wrap (absent on one row), and
 * how much taller than one row a phone's credit is at large text (absent on one row).
 */
export const MAP_OVERLAY_VARS = { footerHeight: '--map-footer-h', keyHeight: '--map-key-h', topBarExtra: '--map-top-bar-extra', creditExtra: '--map-credit-extra' } as const;
export function publishMapOverlayVar(name: (typeof MAP_OVERLAY_VARS)[keyof typeof MAP_OVERLAY_VARS], value: string | null): void {
  if (typeof document === 'undefined') return;
  if (value == null) document.documentElement.style.removeProperty(name);
  else document.documentElement.style.setProperty(name, value);
}

/** The header row: logo and search on the left, mode tabs and buttons on the right. */
export const MAP_TOP_BAR_SLOT = 'top-6 left-6 right-6 h-[28px] sm:h-[max(28px,2rem)]';
/** CIV-6286: under the top bar on the side its buttons wrap on, however many rows they take: 56px (SIDEBAR_CARD_TOP_DESKTOP)
 *  plus the rows below the first. */
export const MAP_BELOW_TOP_BAR_DESKTOP = 'sm:top-[calc(56px+3.5*var(--text-grow,0px)+var(--map-top-bar-extra,0px))]';
/** The "More filters" panel, 2.5rem below its button in the bar's first row: under every row the buttons wrap onto, and it
 *  scrolls where the window is too short for it (CIV-7578). 5.5rem is the bar's inset, that 2.5rem and the same inset below. */
export const MORE_FILTERS_PANEL_SLOT = 'absolute top-[calc(2.5rem+var(--map-top-bar-extra,0px))] right-0 max-h-[calc(100dvh-5.5rem-var(--map-top-bar-extra,0px))] overflow-y-auto';
/** Less than this below the bar is a tall chip in its one row (Compare's outlined pair), not another row, in px. */
const WRAPPED_ROW_MIN = 14;
/** How far the top bar's buttons run below the bar, for MAP_OVERLAY_VARS.topBarExtra; null while they fit in one row. */
export function topBarExtra(barBottom: number, buttonsBottom: number): string | null {
  const extra = Math.round(buttonsBottom - barBottom);
  return extra > WRAPPED_ROW_MIN ? `${extra}px` : null;
}
/** How a reader inside the top bar finds the bar AppHeaderBar placed (one spelling of its overlay name). */
export const MAP_TOP_BAR_SELECTOR = '[data-map-overlay="top-bar"]';
/** sm and up: the bottom-left pills and the bottom-right counts share one row, so the pills wrap upward before the counts. Phones drop it (contents). */
export const MAP_FOOTER_ROW_SLOT = `max-sm:contents absolute ${R.edge} ${E.left} ${E.footerRight} flex items-end justify-between gap-2 pointer-events-none`;
/** sm and up: the footer row's right end, the on-demand failed notice (768 up) then the counts (CIV-1057). Phones drop it (contents). */
export const MAP_FOOTER_RIGHT_SLOT = 'max-sm:contents ml-auto shrink-0 flex items-end gap-2';
/** 768 and up: the on-demand failed notice in the footer row, beside the agencies loading pill (CIV-1057). */
export const MAP_FOOTER_NOTICE_SLOT = 'flex shrink-0 pointer-events-none';
/** Compare: the same row over the left map only, so its pills and the analytics prompt wrap upward instead of running
 *  across the divider (CIV-1137). */
export const MAP_FOOTER_ROW_COMPARE_SLOT = `max-sm:contents absolute ${R.edge} ${E.left} ${E.compareFooterRight} flex items-end justify-between gap-2 pointer-events-none`;
/** Compare (sm and up): the loading and "couldn't load" pills report both maps, so they leave the left-map footer row for
 *  the screen's bottom-right corner, beside the map controls, where they sit outside Compare (fixed: the row is a
 *  positioned box of its own). Phones have no Compare. */
export const MAP_COUNTS_COMPARE_SLOT = `sm:fixed sm:${R.edge} sm:${E.footerRight}`;
/** Compare (sm and up): the search box stops the same 1.5rem short of the divider, so it never runs onto map B
 *  (CIV-844, 768 wide). `left` is the box's measured left edge in px. */
export function compareSearchMaxWidth(left: number): string {
  return `calc(50vw - 2px - 1.5rem - ${left}px)`;
}
/** On the top bar in Compare, in windows too narrow for it: a folded tab's name shows as a small label just under its button,
 *  at once on hover or keyboard focus. Unfolding in the row, as elsewhere, pushed the Mode and Agencies buttons over each other
 *  (CIV-6323), and CIV-398 asks that the name never moves its neighbours. */
export const COMPARE_TAB_NAMES_BELOW = [
  'max-[1023px]:[&_button:has([data-tab-folded])]:relative max-[1023px]:[&_button:has([data-tab-folded])]:!gap-0 max-[1023px]:[&_button:has([data-tab-folded])]:!pr-2.5',
  'max-[1023px]:[&_[data-tab-folded]]:absolute max-[1023px]:[&_[data-tab-folded]]:w-max max-[1023px]:[&_[data-tab-folded]]:left-1/2 max-[1023px]:[&_[data-tab-folded]]:top-full max-[1023px]:[&_[data-tab-folded]]:z-20 max-[1023px]:[&_[data-tab-folded]]:mt-1.5 max-[1023px]:[&_[data-tab-folded]]:-translate-x-1/2',
  'max-[1023px]:[&_[data-tab-folded]]:!grid-cols-[1fr] max-[1023px]:[&_[data-tab-folded]]:![transition:none] max-[1023px]:[&_[data-tab-folded]]:pointer-events-none',
  'max-[1023px]:[&_[data-tab-folded]]:rounded-md max-[1023px]:[&_[data-tab-folded]]:border max-[1023px]:[&_[data-tab-folded]]:border-[var(--border-primary)] max-[1023px]:[&_[data-tab-folded]]:bg-[var(--bg-header)] max-[1023px]:[&_[data-tab-folded]]:px-2 max-[1023px]:[&_[data-tab-folded]]:py-1 max-[1023px]:[&_[data-tab-folded]]:text-[var(--text-primary)]',
].join(' ');
/** Compare (sm and up): the room the top bar keeps for the search box, up to just past the divider. The box itself stops
 *  before the divider (above), so keeping its full width left empty space that pushed the Mode and Agencies buttons over
 *  each other and off the screen under about 750px (CIV-6323). `min` is the box's usual narrowest width. */
export function compareSearchRoom(left: number, min: string): { minWidth: string; maxWidth: string } {
  const room = `calc(50vw + 0.75rem - ${left}px)`;
  return { minWidth: `min(${min}, ${room})`, maxWidth: room };
}
/** Phones: the About pill and the credit along the bottom edge. They always stop short of the map controls in the
 *  bottom-right corner (CIV-5010: a long agency credit ran under the round map button), and the credit shrinks, dropping
 *  agency names, rather than wrapping: 1.5rem left inset + the row + a 0.5rem gap + the 32px controls + their 1.5rem
 *  right inset. The controls don't grow with the text, so their part is in px (CIV-7391). */
export const MAP_FOOTER_PILLS_PHONE_SLOT = `max-sm:absolute max-sm:bottom-6 ${E.phoneLeft} max-sm:max-w-[calc(100vw-3.5rem-32px)] max-sm:flex-nowrap`;
/** Phones, at text so large that even the shortest credit is wider than that row (CIV-7391: "+3" ran under the location
 *  button and off the screen): the credit goes above About and its words wrap, so all of it shows. */
export const MAP_FOOTER_PILLS_PHONE_STACKED = 'max-sm:!flex-wrap-reverse';
export const MAP_CREDIT_PHONE_STACKED = 'max-sm:!h-auto max-sm:min-h-[32px] max-sm:!rounded-2xl max-sm:!px-[12px] max-sm:py-[8px]';
export const MAP_CREDIT_TEXT_PHONE_STACKED = 'max-sm:!whitespace-normal max-sm:!leading-snug max-sm:min-w-0 max-sm:[overflow-wrap:anywhere]';
/** A phone's one row of footer pills, in px (MAP_PILL_HEIGHT on phones). */
export const MAP_PHONE_PILL_PX = 32;
/** Phones: the loading and count pills, one row above the footer pills. */
export const MAP_COUNTS_PHONE_SLOT = `max-sm:absolute ${R.phoneCounts} ${E.phoneLeft}`;
/** The map key (Settings, "Show map legend"): bottom-left above the footer row; phones one row higher, above the
 *  loading and count pills (CIV-1070: the loading pill covered its last row). */
// CIV-4685 (Ryan: "positoning of the legend right here is random right"): the key shares the footer chip row's left edge
// (E.left) and sits one row-gap above it, on every map and whether or not a sidebar shows. CIV-1922 had tied it to the
// sidebar cards' edge (--sidebar-left), which left it at a stale offset, lined up with nothing, when no card was open.
export const MAP_LEGEND_SLOT = `absolute ${R.phoneAboveCounts} ${R.aboveFooter} ${E.left}`;
/** Map apps (Studio, the Live tool; CIV-1821): the sidebar column, at the map's left inset from just under the top bar
 *  down to the row above the map key and the footer, as the notice pill stops (the key's height is 0 without a key). */
export const MAP_APP_SIDEBAR_SLOT = `absolute top-3 ${E.left} bottom-[calc(2rem+var(--map-footer-h,2rem)+var(--map-key-h,0px))]`;
/** History's year scrubber: the bottom-right corner beside the controls (the overlap check covers it with the footer). */
export const MAP_SCRUBBER_SLOT = `absolute ${R.edge} ${E.scrubberRight}`;
export const MAP_SCRUBBER_WIDTH = 'w-[260px]';
/** The locate, export and zoom stack in the bottom-right corner. */
export const MAP_CONTROLS_SLOT = `absolute ${R.edge} ${E.controlsRight}`;
/** A centred notice pill one row above the bottom-left pills, clear of the controls; `raised` sits one row higher
 *  (CIV-1057). Phones put it above the counts row: the "Error" pill, with any other hint raised over it. On sm and up the footer row can wrap upward, so the pill sits
 *  above its measured height (--map-footer-h, from mapFooterStyle on the map app's root). */
export const MAP_NOTICE_SLOT = `absolute ${R.notice} ${R.noticeUnderPrompt} ${E.noticeSides} flex justify-center`;
export const MAP_NOTICE_SLOT_RAISED = `absolute ${R.noticeRaised} ${R.noticeRaisedUnderPrompt} ${E.noticeSides} flex justify-center`;
/** Sidebar cards on sm and up stop 7px above the footer row however far it wraps (CIV-1137): 56px top, the row's
 *  1.5rem inset and its measured height (--map-footer-h, published on <html>, so the cards outside the map app see it), and
 *  above the map key when it shows (--map-key-h, from MapLegendCard; 0 without it). CIV-6301: every card, not only Studio's:
 *  Live's route list covered the key's colours on a shorter window. */
export const SIDEBAR_CARD_BOTTOM_LIMIT = 'max-h-[calc(100vh-80px-5*var(--text-grow,0px)-var(--map-footer-h,2rem)-var(--map-key-h,0px))]';
/** Phones: while the analytics prompt shows under the header (its bottom edge measured at 92px), the sidebar cards start
 *  below it instead of under the search bar, so it never covers a card's back link (CIV-1137). The gap is the cards' own
 *  8px (gap-2), so the prompt sits like one more card above them (Ryan). */
export const SIDEBAR_CARD_TOP_BELOW_CONSENT = 'max-sm:[html[data-consent-prompt]_&]:top-[calc(100px+6.5*var(--text-grow,0px))]';
/** ...and stop at the same place above the bottom pills, 42px shorter. */
export const SIDEBAR_CARD_MAX_H_BELOW_CONSENT = 'max-sm:[html[data-consent-prompt]_&]:max-h-[calc(100dvh-160px-8*var(--text-grow,0px)-var(--map-credit-extra,0px))]';
/** The footer row's height before it is measured: one row of pills (h-8). */
export const MAP_FOOTER_HEIGHT_FALLBACK = '2rem';
/** Sets --map-footer-h, the footer row's measured height in px, for the notice slots; the fallback until measured. */
export function mapFooterStyle(footerHeight?: number | null): CSSProperties {
  return { '--map-footer-h': footerHeight ? `${footerHeight}px` : MAP_FOOTER_HEIGHT_FALLBACK } as CSSProperties;
}
/**
 * The one place for the site's prompts: the analytics prompt, Data saver and the update notice (CIV-2004, Ryan chose 1:
 * "I thought the other ones were centered"). Centred; under the header on phones, clear of the map controls and footer
 * links. On sm and up it sits on the row just above the footer pills, the same gap as every other row (#1887, Ryan: "This
 * notice is not aligned well": it floated two rows up); the notice pills step up a row while it shows (noticeUnderPrompt).
 * inset-x-0 + mx-auto + w-fit centres without the left-1/2 shrink-to-fit squeeze that wrapped the text on phones.
 */
export const MAP_PROMPT_SLOT = 'fixed inset-x-0 mx-auto w-fit max-w-[calc(100vw-2rem)] top-[4.25rem] sm:top-auto sm:bottom-[calc(2rem+var(--map-footer-h,2rem)+var(--map-key-h,0px))]';
/** App-level status pills (loading the map, a load error), centred along the bottom. */
export const MAP_STATUS_SLOT = `absolute left-1/2 ${R.status} -translate-x-1/2`;
