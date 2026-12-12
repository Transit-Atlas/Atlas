import React from 'react';
import { FEATURES } from '../../shared/config';
import { FOLD_OPEN, FOLD_SHUT } from './ModeTransition';
import { TRANSITION_BASE } from '../styles';

/** A folded tab opening on hover or focus unfolds before it fades in, as `FOLD_OPEN` (written out: Tailwind reads whole class names). */
const FOLD_PEEK = 'group-hover/tab:[transition:grid-template-columns_200ms_ease-out,opacity_150ms_ease-out_150ms] group-focus-visible/tab:[transition:grid-template-columns_200ms_ease-out,opacity_150ms_ease-out_150ms]';

/**
 * The text part of a top-bar mode tab (Live, History, Compare). While another mode is active the
 * text slides shut so only the icon shows; the tab keeps a title and aria-label naming it. The
 * width change is a short transition, turned off for people who prefer reduced motion.
 */
export function ModeTabLabel({ collapsed, children }: { collapsed: boolean; children: React.ReactNode }) {
  // The width animates as a grid column going between 0fr and 1fr, so it runs over the text's real
  // width both ways. A max-width transition to a guessed ceiling (the old 10rem) spends most of its
  // time above the text's width when opening, so opening looked like a jump while closing looked smooth.
  // CIV-1567 (beta): the text fades before it folds (and unfolds before it fades in), so it is never seen cut off.
  const timing = FEATURES.modeTransitions
    ? (collapsed ? `${FOLD_SHUT} ${FOLD_PEEK}` : FOLD_OPEN)
    : `transition-[grid-template-columns,opacity] ${TRANSITION_BASE} motion-reduce:transition-none`;
  return (
    <span
      className={`grid ${timing} ${
        collapsed
          ? 'grid-cols-[0fr] opacity-0 group-hover/tab:grid-cols-[1fr] group-hover/tab:opacity-100 group-focus-visible/tab:grid-cols-[1fr] group-focus-visible/tab:opacity-100'
          : 'grid-cols-[1fr] opacity-100'
      }`}
      aria-hidden={collapsed || undefined}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap">
        {children}
      </span>
    </span>
  );
}

/** Class tweaks for a collapsed tab: tighter padding and no gap beside the hidden text. */
export function modeTabSpacing(collapsed: boolean): string {
  return collapsed ? 'px-2.5 gap-0' : 'px-3 gap-1.5';
}

/**
 * The one rule for the top-bar mode tabs: while any non-map view is on (History, Live, Compare,
 * Night, Frequent Service, or a future one), every tab that is not the selected one shows only its
 * icon. On the plain map all tabs stay expanded, except on a narrow top bar (`narrow`, below 1088px
 * wide), where the unselected tabs also show only their icon so the bar fits on one line without
 * squeezing the search bar, whose width the cards below it copy (#1007).
 * The non-map rule is off when the feature is off (public).
 * On a compact top bar (`compact`, below 816px wide) the selected tab folds too, since its text
 * and count are the next thing to give when the search bar would otherwise shrink below a usable
 * width (#1020). The selected tab keeps its pressed look, so the icon still says which view is on.
 */
export function modeTabCollapsed(enabled: boolean, nonMapViewActive: boolean, selected: boolean, narrow = false, compact = false): boolean {
  return compact || (!selected && ((enabled && nonMapViewActive) || narrow));
}

/**
 * Below this width the top bar has no room for the mode tabs' text beside a full-width search bar
 * and the filters (measured with History "22+" and Compare showing, Live off; rescan if a tab is added).
 */
export const NARROW_TOP_BAR_QUERY = '(max-width: 1087px)';

/**
 * Below this width even the selected tab and the Compare "Both maps" label fold to their icon or
 * badge, so the search bar keeps at least 128px (the width its "Find routes…" hint needs) down to
 * 640px, the tablet lower bound. Measured with History "22+" and Compare showing, Live off; rescan
 * if a tab or top-bar chip is added (#1020).
 */
export const COMPACT_TOP_BAR_QUERY = '(max-width: 815px)';

const ModeTabsContext = React.createContext(false);

/** Wrap the page once with whether a non-map view is active. Tabs read it, so none decides on its own. */
export const ModeTabsProvider = ({ nonMapViewActive, children }: { nonMapViewActive: boolean; children: React.ReactNode }) => (
  <ModeTabsContext.Provider value={nonMapViewActive}>{children}</ModeTabsContext.Provider>
);

/** True when the other mode tabs should collapse (a non-map view is on). Feature flag applied by the provider's caller. */
export const useModeTabsCollapseOthers = () => React.useContext(ModeTabsContext);
