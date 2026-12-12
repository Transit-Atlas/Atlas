import React from 'react';
import { FEATURES } from '../../shared/config';
import { APP_TAB_ACTIVE, APP_TAB_INACTIVE, HOVER_TRANSITION, PILL_COUNT, TOP_BAR_TAB_INACTIVE, TRANSITION_BASE } from '../styles';
import { ModeTabLabel, modeTabSpacing, modeTabCollapsed, useModeTabsCollapseOthers, NARROW_TOP_BAR_QUERY, COMPACT_TOP_BAR_QUERY } from './ModeTabLabel';
import { useMediaQuery } from '../hooks/useMediaQuery';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)]';

/**
 * A collapsed tab shows its name while hovered or keyboard-focused (the label in ModeTabLabel
 * opens), and the controls to its right move over to make room. Tailwind only applies `hover:` on
 * devices that can hover, so touch screens never expand it.
 */
/** The phone pill shape shared by the "More" menu's button and the tabs inside that menu. */
const PHONE_PILL = 'flex h-8 px-3 items-center gap-1.5 rounded-full text-xs font-bold border';

const MODE_TAB_PEEK = 'hover:gap-1.5 focus-visible:gap-1.5 hover:pr-3 focus-visible:pr-3';

/**
 * One app tab (Live, History, Compare) in the top bar, or as an item in the phone "More" menu.
 * Every mode switches in place through `onClick` (no page load, so the map stays mounted, #888);
 * none of them is a link. `variant="menu-trigger"` is the phone top bar's button that opens that
 * menu: it names the current mode, takes `expanded` and a `trailing` chevron, and is not a toggle.
 */
export default function ModeTab({
  icon, label, extra, active, onClick, onWarm, ariaLabel, variant = 'bar', expanded, trailing, dimmed = false,
}: {
  icon?: React.ReactNode;
  label: string;
  /** Small count after the label, e.g. "7" or "22+". */
  extra?: React.ReactNode;
  active: boolean;
  onClick: () => void;
  /** Hover, focus or touch: the user is about to open this mode, so start loading what it needs. */
  onWarm?: () => void;
  ariaLabel?: string;
  variant?: 'bar' | 'menu' | 'menu-trigger';
  /** menu-trigger only: whether the menu it opens is open. */
  expanded?: boolean;
  /** menu-trigger only: shown after the label (the chevron). */
  trailing?: React.ReactNode;
  /** CIV-1861: this view has no data over the map's city. The tab stays, dimmed, and tapping it says where it does. */
  dimmed?: boolean;
}) {
  // CIV-1567 (beta): folding, the gap and padding wait for the label to fade (FOLD_SHUT), so the word fades in place.
  // Shrinks to its icon while a non-map view is on, or on a narrow top bar, and this tab is not the selected one; on a compact top bar the selected one shrinks too.
  const collapsed = modeTabCollapsed(true, useModeTabsCollapseOthers(), active, useMediaQuery(NARROW_TOP_BAR_QUERY), useMediaQuery(COMPACT_TOP_BAR_QUERY));
  // On the bar an unselected tab takes the top bar's outline (CIV-1020); the phone menu's items sit in a panel and keep the panel border.
  const state = active ? APP_TAB_ACTIVE : variant === 'menu' ? APP_TAB_INACTIVE : TOP_BAR_TAB_INACTIVE;
  const dim = dimmed && !active ? ' opacity-50' : '';
  const extraEl = extra != null && extra !== '' ? <span className={PILL_COUNT}>{extra}</span> : null;
  // CIV-3838: the spoken name starts with the tab's own words and count ("Live 9"), so a screen reader says what's on
  // screen (axe label-content-name-mismatch); a different ariaLabel (History's "Back to …") follows them.
  const shown = extraEl ? `${label} ${extra}` : label;
  const name = ariaLabel && ariaLabel !== label ? `${shown}, ${ariaLabel}` : shown;
  // CIV-5046: the bar's and the phone menu's tabs warm the mode the same way, and read the same words.
  const warm = { onPointerEnter: onWarm, onFocus: onWarm, onTouchStart: onWarm };
  // The bar's tab and its phone-menu copy are one pressable mode tab; only their look differs.
  const tab = { type: 'button' as const, onClick, ...warm, 'aria-pressed': active, 'aria-label': name, 'data-mode-tab': true };
  const words = <><span>{label}</span>{extraEl && ' '}{extraEl}</>;
  if (variant === 'menu-trigger') {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={name}
        aria-expanded={expanded}
        className={`${PHONE_PILL} max-sm:h-[32px] shrink-0 ${HOVER_TRANSITION} ${FOCUS} ${state}`}
      >
        {icon}
        <span>{label}</span>
        {trailing}
      </button>
    );
  }
  if (variant === 'menu') {
    return (
      <button
        {...tab}
        className={`sm:hidden ${PHONE_PILL} ${FOCUS} ${state}${dim}`}
      >
        {icon}
        {words}
      </button>
    );
  }
  return (
    <button
      {...tab}
      title={collapsed ? label : undefined}
      className={`group/tab hidden sm:flex h-8 ${modeTabSpacing(collapsed)} items-center rounded-full shrink-0 transition-[color,background-color,border-color,padding,gap] ${TRANSITION_BASE} motion-reduce:transition-none ${FEATURES.modeTransitions && collapsed ? 'delay-100' : ''} text-xs font-bold border ${FOCUS} ${state} ${collapsed ? MODE_TAB_PEEK : ''}${dim}`}
    >
      {icon}
      <ModeTabLabel collapsed={collapsed}>{words}</ModeTabLabel>
    </button>
  );
}
