/**
 * Shared structural class constants for Atlas UI primitives.
 * Color tokens live in CSS variables (index.css). These handle shape and surface (nothing has a shadow).
 */

import type { CSSProperties } from 'react';

/** Glass panel surface: background + blur + primary border */
export const SURFACE = 'bg-[var(--bg-panel)] backdrop-blur-md border border-[var(--border-primary)]';

/** A page's card or chart panel: the panel's border on the softer card shade (CIV-7725). */
export const CARD_SURFACE = 'bg-[var(--bg-card)] border border-[var(--border-primary)]';

/**
 * The outline of the map top bar's unselected pills and round buttons (CIV-1020, Ryan: "a light outline"): a little firmer
 * than the panel border so they stand out on the light map; stronger again in high contrast (index.css). Selected pills keep
 * their own edge.
 */
export const TOP_BAR_OUTLINE = 'border-[var(--top-bar-outline)]';
/** The glass surface with the top bar's outline instead of the panel border. */
export const TOP_BAR_SURFACE = `bg-[var(--bg-panel)] backdrop-blur-md border ${TOP_BAR_OUTLINE}`;

/** Shared transition timing tokens */
export const TRANSITION_FAST = 'duration-150 ease-out';
export const TRANSITION_BASE = 'duration-200 ease-out';
export const TRANSITION_SLOW = 'duration-300 ease-out';
/** CIV-4966: the quickest, for a highlight that follows the pointer (the route chart's bars). */
export const TRANSITION_INSTANT = 'duration-75 ease-out';
/** The ease-out curve of the TRANSITION_* classes, for inline animations (CIV-5299's vehicle card): Tailwind's ease-out. */
export const EASE_OUT_CURVE = 'cubic-bezier(0, 0, 0.2, 1)';
/** CIV-4966: TRANSITION_SLOW on a ::before layer (Tailwind needs the prefixed classes written out whole). */
export const TRANSITION_SLOW_BEFORE = 'before:duration-300 before:ease-out';
/**
 * CIV-4920: the one hover transition for buttons, rows and pills: colours, background and border eased on the fast
 * timing. Hover changes only colours, never a border width or padding, so nothing moves.
 */
export const HOVER_TRANSITION = `transition-colors ${TRANSITION_FAST}`;

const iconButton = (surface: string) => `w-8 h-8 max-sm:w-[32px] max-sm:h-[32px] flex items-center justify-center ${surface} rounded-full text-[var(--text-primary)] hover:text-[var(--accent)] ${HOVER_TRANSITION}`;
/** Circular icon button (w-8 h-8; 32px on phones) */
export const ICON_BTN = iconButton(SURFACE);
/** The same button in the map top bar. */
export const TOP_BAR_ICON_BTN = iconButton(TOP_BAR_SURFACE);


/** Shared panel entrance animations */
export const PANEL_ENTER = `animate-in fade-in slide-in-from-bottom-2 ${TRANSITION_SLOW}`;
export const PANEL_ENTER_LEFT = `animate-in fade-in slide-in-from-left-2 ${TRANSITION_SLOW}`;
export const PANEL_ENTER_TOP = `animate-in fade-in zoom-in-95 slide-in-from-top-1 origin-top-right ${TRANSITION_FAST}`;

/** Right-anchored dropdown card — Settings, Info, etc. */
export const DROPDOWN_PANEL = `absolute top-[calc(4.5rem+var(--map-top-bar-extra,0px))] left-3 right-3 sm:left-auto sm:right-6 sm:w-[360px] h-[calc(100vh-5.5rem-var(--map-top-bar-extra,0px))] flex flex-col ${SURFACE} rounded-2xl overflow-hidden`;

/** Scale + opacity entrance animation for dropdown panels */
export const dropdownAnim = (visible: boolean) =>
  `transition-[opacity,transform] ${TRANSITION_BASE} origin-top-right ${visible ? 'opacity-100 scale-100' : 'opacity-0 scale-95'}`;

/** Generic floating card (dropdown menus, small overlays) */
export const FLOATING_CARD = `${SURFACE} rounded-2xl`;
/** Every sidebar card's surface. */
export const SIDEBAR_CARD_SURFACE = `${SURFACE} rounded-2xl`;

/** Shared shell for a scrollable sidebar card. */
export const PANEL_SHELL = `${FLOATING_CARD} flex flex-col overflow-hidden`;

const pillSurface = (surface: string) => `h-8 max-sm:h-[32px] flex items-center ${surface} rounded-full`;
/** Pill surface (search bar, headway filter row, History's year slider) */
export const PILL_SURFACE = pillSurface(SURFACE);
/** The same pill in the map top bar (the search bar). */
export const TOP_BAR_PILL_SURFACE = pillSurface(TOP_BAR_SURFACE);
/**
 * Compare's grouping outline: the shared filters (Mode, Agencies) and each map's own filters (Frequency, Day,
 * Time) sit in one of these, with the "Both maps" text or the A or B badge at the front, so it reads at a glance
 * which controls change both maps and which change one. Outline only, no fill.
 */
export const COMPARE_GROUP = `flex items-center gap-2 rounded-full border ${TOP_BAR_OUTLINE} p-0.5`;
/** Each compare map's group: the same outline on the map's glass, wrapping to a second line inside it when the half is narrow. */
export const COMPARE_SIDE_GROUP = `flex items-center gap-x-2 gap-y-0.5 rounded-2xl border ${TOP_BAR_OUTLINE} bg-[var(--bg-panel)] backdrop-blur-md p-0.5`;
/** Shared responsive width used by the top search bar */
export const SEARCH_BAR_WIDTH = 'w-full sm:w-[min(18rem,45vw)] xl:w-80';

/** A chart's wide view (ExpandDialog): its widest size. The route card's full-day view, two charts side by side, takes the
 *  wider one so every clock label fits, the last column's "5 AM" included (CIV-3754). */
export const EXPAND_DIALOG_WIDTH = 'max-w-[900px]';
/** CIV-5530 (Ryan picked 1): a dialog of one column (the MCP link's settings), no wider than its content needs. */
export const EXPAND_DIALOG_NARROW_WIDTH = 'max-w-[560px]';
export const EXPAND_DIALOG_WIDE_WIDTH = 'max-w-6xl';
/**
 * CIV-5975 (Ryan, twice: "I said prev that the panel shoudlnt change size between tabs"): a tabbed dialog's one height,
 * the same on every tab; a longer tab scrolls inside it. Set, not measured, so no tab can change it.
 */
export const EXPAND_DIALOG_TABBED_HEIGHT = 'h-[min(640px,calc(100vh-2rem))]';

/** Width constant for panels and cards; matches the responsive search bar on desktop. */
/** CIV-5477: the card column's width from the sm breakpoint up, for a panel that keeps its own phone layout (What's New). */
export const SIDEBAR_PANEL_WIDTH_SM_UP = 'sm:w-72 lg:w-72 xl:w-80 max-w-sm';
export const SIDEBAR_PANEL_WIDTH = `w-[calc(100vw-3rem)] ${SIDEBAR_PANEL_WIDTH_SM_UP}`;

/** #1917: every left card's left edge on sm and up: the search bar's own left edge (--sidebar-left, useSidebarAnchor). The
 *  only place a card's left offset is written; its width comes from sidebarFrameStyle. */
export const SIDEBAR_LEFT_EDGE = 'sm:left-[var(--sidebar-left)]';

/** Shared glass pill geometry; surfaces and borders are supplied by each state. */
export const GLASS_PILL = 'backdrop-blur-md rounded-full';

/** Shared mode-aware control states. */
/** Same selected tint for pills that float over the map: an opaque panel base with the tint laid on top. */
export const CONTROL_ACTIVE_GLASS = 'bg-[var(--bg-panel)] [background-image:linear-gradient(var(--control-active-bg),var(--control-active-bg))] border-[var(--control-active-border)] text-[var(--control-active-fg)]';
export const CONTROL_ACTIVE = 'bg-[var(--control-active-bg)] border-[var(--control-active-border)] text-[var(--control-active-fg)]';
export const CONTROL_INACTIVE = 'bg-[var(--control-inactive-bg)] border-[var(--control-inactive-border)] text-[var(--control-inactive-fg)] hover:bg-[var(--control-hover-bg)]';
/** CIV-4725: an unselected option in a pill group: outlined, no fill, so only the selected option reads as filled. */
export const CONTROL_INACTIVE_OUTLINED = 'bg-transparent border-[var(--control-inactive-border)] text-[var(--control-inactive-fg)] hover:bg-[var(--control-hover-bg)]';
/** Compact filter option button used across agency, hidden-route, and feed lists. */
export const FILTER_OPTION = `px-2.5 py-0.5 rounded-full text-xs font-bold border ${HOVER_TRANSITION} whitespace-nowrap`;
/** App switchers use the same glass pill surface as the filter chips. */
/** Active app tab: the selected tint plus a firmer ring, so it stands out in both themes without a dark fill. */
export const APP_TAB_ACTIVE = `${GLASS_PILL} ${CONTROL_ACTIVE_GLASS} ring-1 ring-[var(--control-active-border)]`;
const appTabInactive = (outline: string) => `${GLASS_PILL} bg-[var(--bg-panel)] ${outline} text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] hover:text-[var(--accent)]`;
export const APP_TAB_INACTIVE = appTabInactive('border-[var(--border-primary)]');
/** The thin line in the map top bar: phones' before "More", and (#1835) between the apps (Live, History) and Compare. */
export const TOP_BAR_DIVIDER = 'w-px h-4 bg-[var(--border-primary)] shrink-0';
/** An unselected app tab in the map top bar. */
export const TOP_BAR_TAB_INACTIVE = appTabInactive(TOP_BAR_OUTLINE);
export const SELECTION_ACTIVE = 'bg-[var(--selection-active-bg)] border-l-2 border-[var(--selection-active-border)]';
export const SELECTION_ACTIVE_TEXT = 'text-[var(--selection-active-fg)]';

/** Bottom map HUD badge (routes, coverage, loading, attribution) */
/** Below PageShell's pinned header (its height is --page-header-h, set by PageShell), plus the gap a page leaves under it (CIV-1897): where a sticky side menu sits and where a jumped-to heading lands. */
export const STICK_BELOW_HEADER = 'lg:top-[calc(var(--page-header-h,3.25rem)+1.25rem)]';
/** Pinned right under PageShell's header at every width, for a row that sticks while the page scrolls under it (CIV-2156's topic pills). */
export const STICK_UNDER_HEADER = 'top-[var(--page-header-h,3.25rem)]';
export const SCROLL_BELOW_HEADER = 'scroll-mt-[calc(var(--page-header-h,3.25rem)+1.25rem)]';
/** The bottom map pills' height (About Atlas, What's New, Feedback, the OpenStreetMap credit, counts); the map key's colour bar uses it too (CIV-4910). 28px at the 14px root; 32px on phones, as tall as the round map buttons. */
export const MAP_PILL_HEIGHT = 'h-8 max-sm:h-[32px]';
// CIV-6397: the one place a cursor is set by class. Links, buttons, a summary and a label around a checkbox get the pointer from
// the global rule (styles/index.css); anything else clickable takes CURSOR_POINTER, and a label or a disabled control that must show
// the arrow takes CURSOR_ARROW. Guard: pillCursor.test fails on a cursor class anywhere else.
export const CURSOR_POINTER = 'cursor-pointer';

// CIV-7391: a small control's press area, at least 24px each way (in px: the root size shrinks rem). Invisible; the control
// keeps its drawn size. The control must be positioned (relative or absolute).
export const HIT_AREA_24 = 'before:absolute before:left-1/2 before:top-1/2 before:h-[24px] before:w-full before:min-w-[24px] before:-translate-x-1/2 before:-translate-y-1/2';
export const CURSOR_ARROW = 'cursor-default';
export const CURSOR_ARROW_WHEN_DISABLED = 'disabled:cursor-default';
/** The arrow over a pill's own pointer (a disabled mode pill). */
export const CURSOR_ARROW_FORCED = '!cursor-default';
// CIV-6090 (Ryan: "idk if this is supposed to be the I cursor when i mouse over it"): a pill that is not a button or a link
// shows the normal arrow, never the text cursor; buttons and links keep their own. Guard: pillCursor.test.
export const MAP_BADGE = 'flex items-center gap-1.5 bg-[var(--bg-panel)] backdrop-blur-md border border-[var(--border-primary)] rounded-full px-3 not-[:is(a,button)]:cursor-default';
/** The map key's pill (CIV-4910): it clips its colours to its own ends and has no border, which would show as a rim round them. */
export const MAP_KEY_PILL = 'flex w-max max-w-full items-stretch overflow-hidden rounded-full';
/** Its white part: MAP_BADGE's surface and border, on the left end only, meeting the first colour in a straight edge.
 *  Where a phone has no room for it all, the unit drops under the word, so the last colour is never cut off. */
export const MAP_KEY_PILL_HEADING = 'flex min-w-min flex-wrap content-center items-center gap-x-[0.3em] leading-none rounded-l-full border border-r-0 border-[var(--border-primary)] bg-[var(--bg-panel)] backdrop-blur-md pl-3 max-sm:pl-2.5 pr-2 max-[24.3125rem]:pr-0.5 text-xs whitespace-nowrap text-[var(--text-muted)]';
export const MAP_BADGE_COUNT = 'text-xs font-black text-[var(--text-primary)]';
/**
 * A 44px tap area on phones for a control drawn smaller (a 25px pill), without changing how it looks: an invisible
 * box 10px above and below it takes the tap. Desktop keeps the control's own size.
 */
export const PHONE_TAP_AREA = "relative max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:-inset-y-[10px] max-sm:after:content-['']";

export const MAP_BADGE_LABEL = 'text-xs font-semibold leading-none text-[var(--text-muted)]';

/** Full-width border-b list row — suggestion lists, route lists, any clickable row inside a panel */
export const LIST_ROW = `flex items-center justify-between w-full px-4 py-2.5 border-b border-[var(--border-primary)] last:border-0 hover:bg-[var(--bg-btn-hover)] ${HOVER_TRANSITION} text-left group`;

/** Card-style list row: uses whitespace instead of a browser-like divider. */
export const LIST_ROW_SPACED = `flex items-center justify-between w-full px-4 py-2.5 mb-0.5 hover:bg-[var(--bg-btn-hover)] ${HOVER_TRANSITION} text-left group`;

/** Primary text inside a LIST_ROW */
export const LIST_ROW_PRIMARY = `text-xs font-black text-[var(--text-primary)] group-hover:text-[var(--accent)] ${HOVER_TRANSITION} leading-tight`;

/** Dim sub-label inside a LIST_ROW */
export const LIST_ROW_DIM = 'text-xs text-[var(--text-muted)] font-bold';

/** Shared agency-browser row used by Info and History agency lists. */
export const AGENCY_LIST_ROW = 'w-full flex items-center justify-between px-5 py-2 hover:bg-[var(--bg-btn-hover)] transition-colors text-left';
export const AGENCY_LIST_PRIMARY = 'text-xs text-[var(--text-primary)] min-w-0 line-clamp-2 break-words';

/** Floating panel title bar — Near You, Live Vehicles list, etc. */
export const PANEL_TITLE_BAR = 'flex items-center gap-1.5 px-4 pt-3 pb-2.5 border-b border-[var(--border-primary)] shrink-0';

/** Title text inside PANEL_TITLE_BAR */
export const PANEL_TITLE = 'text-xs font-black text-[var(--text-dim)]';

/** Back + card title row inside a floating panel */
export const PANEL_CARD_HEADER = 'flex items-start gap-2 px-4 pt-3 pb-2.5 border-b border-[var(--border-primary)] shrink-0';

/** Section label inside a floating panel list */
/** Region heading in an agency list (About panel's agency list, History's agency chooser). */
export const LIST_REGION_HEAD = 'px-5 pt-3 pb-1 text-xs font-bold text-[var(--text-dim)]';

/** The filter block above an agency list (search and pills), with one divider under it. */
export const AGENCY_LIST_FILTERS = 'shrink-0 px-4 pt-3 pb-2 bg-[var(--bg-panel)] border-b border-[var(--border-primary)] space-y-2';

/** A row of filter pills that scrolls sideways instead of wrapping. */
export const PILL_SCROLL_ROW = 'flex gap-1.5 overflow-x-auto items-center [&::-webkit-scrollbar]:hidden';

/** A section heading's type and height, for a heading that takes its sides from the rows under it. */
export const PANEL_SECTION_HEAD_TEXT = 'py-2 text-xs font-black text-[var(--text-dim)]';
export const PANEL_SECTION_HEAD = `px-4 ${PANEL_SECTION_HEAD_TEXT}`;
/** The agency card's route rows' side padding (CardRouteList), so a heading over them lines up with their figures (CIV-2057). */
export const CARD_ROUTE_ROW_INSET = 'px-3';

/** Scrollable body inside a floating panel */
export const PANEL_BODY = 'flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar min-h-0';

/** Empty / loading copy inside a panel row */
/** Its text alone, for the same line inside a card that already has its own padding (PanelEmpty inline). */
export const PANEL_EMPTY_TEXT = 'text-xs text-[var(--text-muted)] font-bold';
export const PANEL_EMPTY = `px-4 py-3 ${PANEL_EMPTY_TEXT}`;

/**
 * Inline notice / warning (outdated schedule, corrected data, outside filters).
 * Use via CardHelpNotice — these tokens keep one visual language.
 */
export const CARD_NOTICE = 'text-xs font-normal text-[var(--text-dim)]';
/** The count after a pill's or tab's label ("Live 9", "TTC 4"): lighter than the label, never bold (CIV-3320, Ryan
 *  2026-11-30: "similar to the live pill should the number in the agency pill be not bolded"). */
export const PILL_COUNT = 'font-normal text-[var(--text-dim)]';
/** A link inside running text (the legal pages' links, the MCP page's privacy line). */
export const TEXT_LINK = 'text-[var(--accent)] hover:underline';
/** A short grey note inside a card (the route card's pattern label and "No midday service."; the chart's period
 *  name and legend). Bold, to read beside the card's bold rows. */
export const CARD_NOTE = 'text-xs font-bold text-[var(--text-dim)]';
/**
 * A text or number box in a form (the MCP page's link card and its Generate page): one look, sized by the place it sits.
 * Its width is the caller's (FORM_FIELD_WIDE for a name, FORM_FIELD_NARROW for a number). Guard: mcpFormFields.test.ts.
 */
export const FORM_FIELD = 'rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-1.5 text-sm text-[var(--text-primary)]';
export const FORM_FIELD_WIDE = 'w-full max-w-md';
export const FORM_FIELD_NARROW = 'w-28';
/** A small section label ("Westbound", "On-demand service", the filter panel's "Mode"). */
export const CARD_SECTION = 'text-xs font-black text-[var(--text-dim)]';
/** A heading inside the chart area (the trip-time strip's "Trip time"). */
export const CHART_HEADING = 'text-xs font-bold text-[var(--text-muted)]';
/** The gap under a small heading before its content (a list's section head, a chart's title). */
export const HEADING_GAP = 'mb-1';
/** Footer block under card content (spacing only, no divider) */
export const CARD_NOTICE_FOOTER = 'mt-2 pt-1';
/** In-list notice padding (e.g. outside-filters control) */
export const CARD_NOTICE_INLINE = 'px-4 pt-2 pb-1 opacity-80';

/**
 * Pill search box wrapper inside panels and dropdowns. Same look as the top search bar (surface,
 * edge, height, roundness, icon and text), so every search field matches.
 */
export const SEARCH_PILL = 'flex items-center h-8 bg-[var(--bg-panel)] border border-[var(--border-primary)] rounded-full pl-2 pr-3 gap-2.5';

/** The magnifier in every search field, the top search bar included. */
export const SEARCH_ICON = 'w-3.5 h-3.5 text-[var(--text-dim)] shrink-0';

/** Search input text field (inside SEARCH_PILL). `min-w-0` lets it shrink below its default width, so in a narrow pill the clear X stays inside (#1563). */
export const SEARCH_FIELD = 'flex-1 min-w-0 bg-transparent text-xs font-bold text-[var(--text-primary)] placeholder:text-[var(--text-dim)] focus:outline-none';

// Z-index stack — use these everywhere instead of inline z-[NNN] magic numbers
export const Z_MAP_OVERLAY = 'z-[500]';   // App-level opacity wrappers (Corridors, Live mounts)
export const Z_PANEL     = 'z-[1000]';    // Sidebars, panels, map overlays
export const Z_HEADER    = 'z-[1100]';    // Header row, in-app right-side button bars
export const Z_DROPDOWN  = 'z-[1200]';    // Autocomplete dropdowns, app drawer panel
export const Z_MODAL_BG  = 'z-[1400]';    // InfoPanel backdrop
export const Z_MODAL_TOP = 'z-[1500]';    // FilterPanel backdrop (above InfoPanel)
export const Z_PANEL_RAISED = 'z-[1001]'; // One step above the panels: Compare's map labels and link button, so a chip's menu opens over the phone route sheet

/** The top of everything that sits under the search bar: 7px below it (the bar ends at 49px on desktop, 51px on phones).
 *  The desktop step is its own token for a phone layout that starts somewhere else (Compare's lower map). */
// Map overlay slots: one layout table for every fixed overlay over the map (CIV-1136), kept in mapOverlayLayout.ts.
export {
  MAP_TOP_BAR_SLOT, MAP_FOOTER_ROW_SLOT, MAP_FOOTER_ROW_COMPARE_SLOT, MAP_COUNTS_COMPARE_SLOT, MAP_FOOTER_RIGHT_SLOT, MAP_FOOTER_NOTICE_SLOT, MAP_FOOTER_PILLS_PHONE_SLOT, MAP_COUNTS_PHONE_SLOT, MAP_LEGEND_SLOT, MAP_CONTROLS_SLOT, MAP_APP_SIDEBAR_SLOT,
  MAP_NOTICE_SLOT, MAP_NOTICE_SLOT_RAISED, MAP_FOOTER_HEIGHT_FALLBACK, mapFooterStyle, MAP_PROMPT_SLOT, MAP_STATUS_SLOT,
} from './mapOverlayLayout';
import { SIDEBAR_CARD_BOTTOM_LIMIT, SIDEBAR_CARD_TOP_BELOW_CONSENT, SIDEBAR_CARD_MAX_H_BELOW_CONSENT } from './mapOverlayLayout';

export const SIDEBAR_CARD_TOP_DESKTOP = 'sm:top-[calc(56px+3.5*var(--text-grow,0px))]';
export const SIDEBAR_CARD_TOP = `top-[calc(58px+2*var(--text-grow,0px))] ${SIDEBAR_CARD_TOP_DESKTOP}`;
/** Every sidebar card's placement: SIDEBAR_CARD_TOP plus its left edge. */
export const SIDEBAR_CARD_SLOT = `absolute ${SIDEBAR_CARD_TOP} ${SIDEBAR_CARD_TOP_BELOW_CONSENT} left-6 ${SIDEBAR_LEFT_EDGE}`;
export const SIDEBAR_CARD = `${SIDEBAR_CARD_SLOT} ${Z_PANEL}`;
/** A full-page tool inside the map app (Studio Schedules, CIV-2182): covers the map under the app's own top bar and scrolls
 *  itself. Not PageShell, which brings the site header of a separate content page. Its column: MAP_APP_PAGE_COLUMN. */
// CIV-4612: one step above the map's overlays, so the map's footer ("0 routes, 0 agencies" for the hidden map) no longer shows
// over the page; the top bar (Z_HEADER) stays above it.
export const MAP_APP_PAGE = `fixed inset-0 ${Z_PANEL_RAISED} overflow-y-auto bg-[var(--bg-app)] text-[var(--text-primary)]`;
/** The centred column of a MAP_APP_PAGE, starting below the app's top bar, however many rows its buttons take (CIV-6286). */
export const MAP_APP_PAGE_COLUMN = 'mx-auto flex w-full max-w-3xl flex-col px-4 pt-20 sm:pt-[calc(5rem+var(--map-top-bar-extra,0px))] pb-10 sm:px-6';
/** Every sidebar card's tallest size: it stops above the bottom pills, on sm and up however far the footer row wraps,
 *  and its list scrolls inside. */
export const SIDEBAR_CARD_MAX_H = `${SIDEBAR_CARD_BOTTOM_LIMIT} max-sm:max-h-[calc(100dvh-118px-3.5*var(--text-grow,0px)-var(--map-credit-extra,0px))] ${SIDEBAR_CARD_MAX_H_BELOW_CONSENT}`;

/**
 * The one sidebar card frame (the map's route card, Compare's second card, History's route card; CIV-1117 row 15): the
 * slot under the search bar, its width and tallest size, and the fade and small slide as it opens and closes.
 */
export function sidebarCardFrame(visible: boolean, { z = Z_PANEL, extra = '' }: { z?: string; /** More classes (a phone width). */ extra?: string } = {}): string {
  return `${SIDEBAR_CARD_SLOT} ${z} ${SIDEBAR_PANEL_WIDTH} ${extra} ${SIDEBAR_CARD_MAX_H} flex flex-col gap-3 transition-[opacity,transform] duration-200 ease-out ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'}`.replace(/\s+/g, ' ');
}

/** Fallback sidebar left offset (px) — used until ResizeObserver measures the real position */
export const SIDEBAR_LEFT_FALLBACK = 182;

/** Compare: map B's card under its filter pill, which starts lower where the top bar's buttons wrap (CIV-6286), and the height left. */
export const compareCardPlace = (top: number) => ({
  top: `calc(${top}px + 3.5 * var(--text-grow, 0px) + var(--map-top-bar-extra, 0px))`,
  maxHeight: `calc(100vh - ${top + 64}px - 5 * var(--text-grow, 0px) - var(--map-top-bar-extra, 0px))`,
});

/**
 * Inline placement every sidebar card shares: its left edge (--sidebar-left, the fallback until the
 * real position is measured) and, on desktop, the search bar's width. Callers pass no width on phones.
 */
export function sidebarFrameStyle(sidebarLeft?: number | null, searchBarWidth?: number, compare?: { top: number } | null): CSSProperties {
  return {
    '--sidebar-left': `${sidebarLeft ?? SIDEBAR_LEFT_FALLBACK}px`,
    // #1187: on a narrow desktop window (640px, or 200% zoom) the search bar shrinks for the top-bar buttons, and a
    // card that copied it was 153px wide: rows and hour labels ran into each other. The card keeps the bar's own
    // width (sm:w-72, 18rem) at least, and never runs past the window's right edge.
    ...(searchBarWidth ? { width: `${searchBarWidth}px`, maxWidth: 'none', minWidth: SIDEBAR_CARD_MIN_WIDTH } : {}),
    // Compare (CIV-844, #1792): every card opens below map A's filter pill, still at the search bar's left edge, so the
    // pill never sits over the card's top (the zone card used to keep the search bar's slot under the pill).
    ...(compare ? { top: `calc(${compare.top}px + 3.5 * var(--text-grow, 0px))`, maxHeight: `calc(100vh - ${compare.top + 64}px - 5 * var(--text-grow, 0px))` } : {}),
  } as CSSProperties;
}

/** #1917: the narrowest the search bar and every left card get on sm and up: one number, so a busy top bar can't squeeze
 *  the bar narrower than the cards under it; the pills to its right wrap instead. At larger text it stops at under half the window, or it ran off a tablet (CIV-7578). */
export const SEARCH_BAR_MIN_WIDTH = 'min(18rem, 45vw)';
/** #1187: a sidebar card's narrowest width on sm and up: the search bar's own minimum, kept 1.5rem inside the window. */
export const SIDEBAR_CARD_MIN_WIDTH = `min(${SEARCH_BAR_MIN_WIDTH}, calc(100vw - var(--sidebar-left) - 1.5rem))`;
/** #1917: a top-bar box on the search bar's side keeps its content's width on sm and up, so the bar keeps its minimum. */
export const TOP_BAR_KEEP_WIDTH = 'min-w-0 sm:min-w-fit';

/**
 * CIV-5736 (Ryan, on Studio Live Halifax: "and in studio live why are there dotted lines idgi"; picked 1, plain faint grey):
 * a Live stretch or stop with no reading is step 0's grey token, faint and plain (never dashed), on every Live map, strip
 * and key. Faint keeps it apart from step 0's full grey ("Under 0.5 min"; CIV-2912's concern); noReadingTest guards it.
 */
export const NO_READING_COLOUR_VAR = '--strip-delay-0';
export const NO_READING_OPACITY = 0.35;
/** The no-reading colour as CSS (the strips' swatches and the keys): the token at NO_READING_OPACITY. */
export const NO_READING_CSS = `color-mix(in srgb, var(${NO_READING_COLOUR_VAR}) calc(${NO_READING_OPACITY} * 100%), transparent)`;

/**
 * A dashed line's swatch, the key for a line the map draws dashed: its `color` and its `swatchClassName`. One look for every
 * dashed key (Studio Fleet's earlier schedule).
 */
export const dashedLineSwatch = (color: string) => ({
  color: `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 7px)`,
  swatchClassName: 'w-5 !rounded-none',
});
