import React, { useEffect, useRef } from 'react';
import type { NavigateFunction } from 'react-router';
import { Search, Info, History as HistoryIcon, ChevronDown } from 'lucide-react';
import { LiveIcon } from '../apps/live/components/LiveIcon';
import { MODE_EASE, ModeCrossFadeText, steadyFolds } from '../components/ModeTransition';
import ModeTab from '../components/ModeTab';
import SearchClearButton from '../components/ui/SearchClearButton';
import AtlasLogo from '../components/AtlasLogo';
import { MAP_TOP_BAR_SLOT, TOP_BAR_PILL_SURFACE, TOP_BAR_ICON_BTN, FLOATING_CARD, SEARCH_BAR_WIDTH, SEARCH_BAR_MIN_WIDTH, TOP_BAR_KEEP_WIDTH, Z_HEADER, Z_MODAL_TOP, SEARCH_ICON, CARD_NOTE, TOP_BAR_DIVIDER } from '../styles';
import { COMPARE_TAB_NAMES_BELOW, compareSearchMaxWidth, compareSearchRoom, MAP_OVERLAY_VARS, publishMapOverlayVar, topBarExtra } from '../mapOverlayLayout';
import { LIVE_MAP_TITLE } from '../../shared/liveWording';
import { SEARCH_SHORT_PLACEHOLDER, HISTORY_BUTTON_ACTIVE_LABEL, HISTORY_BUTTON_LABEL, ABOUT_ATLAS, ATLAS_HOME_LABEL, ATLAS_HOME_PURPOSE, LIVE_TAB_LABEL, MORE_APPS_LABEL, COMPARE_LABEL, MORE_LABEL } from '../../shared/noticeCopy';
import { type AppId } from '../../shared/appGate';
import { preloadHistory } from '../utils/historyConfig';
import { HOME_PATH } from '../../shared/rules/paths';
import { ABOUT_PANEL_TOGGLE, PANEL_TOGGLE_ATTR } from '../utils/cardLayer';
import { useSearchKeyboard } from './useSearchKeyboard';

type PortalRef = (el: HTMLDivElement | null) => void;

export interface AppHeaderBarProps {
  infoOpen: boolean;
  headerLeftRef: React.RefObject<HTMLDivElement | null>;
  phoneSearchExpanded: boolean;
  topBarSqueezed: boolean;
  inLive: boolean;
  inHistory: boolean;
  inNight: boolean;
  inStudio: boolean;
  setActiveApp: (app: AppId, path?: string) => void;
  onGoHome?: () => void;
  navigate: NavigateFunction;
  inResearch: boolean;
  searchBarRef: React.RefObject<HTMLDivElement | null>;
  isPhone: boolean;
  phoneSearchCollapsed: boolean;
  compareActive: boolean;
  sidebarLeft: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  query: string;
  setQuery: (q: string) => void;
  searchPlaceholder: string;
  searchBlurTimer: React.RefObject<ReturnType<typeof setTimeout> | undefined>;
  setSearchFocused: (focused: boolean) => void;
  searchFocused?: boolean;
  searchEnterRef: React.RefObject<(() => void) | null>;
  handleSearchClear: () => void;
  showLiveControl: boolean;
  liveAgencyCount: number;
  liveTabOn: boolean;
  liveHere: boolean;
  noteFor: (mode: 'Live' | 'History') => void;
  showHistoryControl: boolean;
  historyExploreAgencyCount: number | null;
  historyHere: boolean;
  compareOn: boolean;
  showCompareControl: boolean;
  viewTabsPortalRef: PortalRef;
  appLinksRef: React.RefObject<HTMLDivElement | null>;
  appLinksOpen: boolean;
  setAppLinksOpen: React.Dispatch<React.SetStateAction<boolean>>;
  moreMenuPortalRef: PortalRef;
  headerPortalRef: PortalRef;
  /** Slot after the chips portal where the one shared Settings gear renders (HeaderControls portals it there). */
  settingsPortalRef?: PortalRef;
  toggleInfo: () => void;
}

/** The top bar: logo, search, mode tabs and the More menu on the left; the filter portal and About button on the right. */
export function AppHeaderBar({
  infoOpen, headerLeftRef, phoneSearchExpanded, topBarSqueezed, inLive, inHistory, inNight, inStudio, setActiveApp, onGoHome,
  navigate, inResearch, searchBarRef, isPhone, phoneSearchCollapsed, compareActive, sidebarLeft, searchInputRef, query, setQuery,
  searchPlaceholder, searchBlurTimer, setSearchFocused, searchFocused = false, searchEnterRef, handleSearchClear, showLiveControl, liveAgencyCount,
  liveTabOn, liveHere, noteFor, showHistoryControl, historyExploreAgencyCount, historyHere, compareOn, showCompareControl,
  viewTabsPortalRef, appLinksRef, appLinksOpen, setAppLinksOpen, moreMenuPortalRef, headerPortalRef, settingsPortalRef, toggleInfo,
}: AppHeaderBarProps) {
  // CIV-5733: the one place every app's and mode's chips and tabs fold, so a page held by a closing view can't skip the fold.
  const barRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => (barRef.current ? steadyFolds(barRef.current) : undefined), []);
  // CIV-6286: the buttons wrap onto more rows in a narrow window; what sits under them on that side starts below the last one.
  const rightRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = rightRef.current;
    const bar = barRef.current;
    if (!el || !bar || typeof ResizeObserver === 'undefined') return;
    const measure = () => publishMapOverlayVar(MAP_OVERLAY_VARS.topBarExtra, topBarExtra(bar.getBoundingClientRect().bottom, el.getBoundingClientRect().bottom));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => { observer.disconnect(); publishMapOverlayVar(MAP_OVERLAY_VARS.topBarExtra, null); };
  }, []);
  const closeSearchLater = useSearchKeyboard({ boxRef: searchBarRef, inputRef: searchInputRef, query, searchFocused, setSearchFocused, blurTimer: searchBlurTimer });
  return (
      <div ref={barRef} className={`absolute ${MAP_TOP_BAR_SLOT} ${infoOpen ? Z_MODAL_TOP : Z_HEADER} flex items-center justify-between pointer-events-none ${compareActive ? COMPARE_TAB_NAMES_BELOW : ''}`} data-map-overlay="top-bar">
      <div ref={headerLeftRef} className={`flex items-center gap-2 pointer-events-auto flex-1 ${TOP_BAR_KEEP_WIDTH} ${phoneSearchExpanded ? '' : 'max-w-[calc(100%-3rem)] mr-2'} sm:max-w-none sm:mr-0`}>
        {/* The logo is "home": it clears every selection, mode and URL parameter, like a fresh visit to "/". */}
        <AtlasLogo
          hideByline
          hideWordmark={phoneSearchExpanded || topBarSqueezed}
          onClick={() => {
            if (inLive || inHistory || inNight || inStudio) {
              // Leaving a mode: switch in place like the mode's own tab, so the map isn't torn down and rebuilt.
              setActiveApp('frequency');
            } else if (onGoHome) {
              onGoHome();
            } else {
              navigate(HOME_PATH);
            }
          }}
          ariaLabel={ATLAS_HOME_LABEL}
          purpose={ATLAS_HOME_PURPOSE}
        />

        {!inResearch && <div className={`flex items-center gap-2 flex-1 ${TOP_BAR_KEEP_WIDTH} lg:flex-initial`}>
        <div className={`flex-1 ${TOP_BAR_KEEP_WIDTH} sm:flex`}>
        {/* The outer box keeps the search slot's width, which the side cards measure; in Compare only the pill inside
            stops short of the divider, so the cards keep their width (CIV-844). */}
        {/* CIV-2001: Studio uses this same box for its page's routes (StudioSearch.tsx); the map's own search stays off there. */}
        <div ref={searchBarRef} className={`${SEARCH_BAR_WIDTH} min-w-0 relative ${phoneSearchCollapsed ? 'hidden' : ''}`} style={isPhone ? undefined : compareActive ? compareSearchRoom(sidebarLeft, SEARCH_BAR_MIN_WIDTH) : { minWidth: SEARCH_BAR_MIN_WIDTH }}>
        <div data-focus-ring className={`relative w-full min-w-0 ${TOP_BAR_PILL_SURFACE} pl-1 pr-3 transition-[max-width] ${MODE_EASE}`} style={compareActive && !isPhone ? { maxWidth: compareSearchMaxWidth(sidebarLeft) } : { maxWidth: '100%' }}>
          <Search className={`absolute left-2 top-1/2 -translate-y-1/2 ${SEARCH_ICON} pointer-events-none`} />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            aria-label={searchPlaceholder}
            onChange={e => {
              setQuery(e.target.value);
              // Enter closes the results while the box keeps focus; typing again reopens them (#847).
              clearTimeout(searchBlurTimer.current);
              setSearchFocused(true);
            }}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); searchEnterRef.current?.(); } }}
            onFocus={() => {
              clearTimeout(searchBlurTimer.current);
              setSearchFocused(true);
            }}
            onBlur={closeSearchLater}
            placeholder=""
            className="w-full min-w-0 bg-transparent text-[var(--text-primary)] pl-7 pr-6 py-0 text-xs font-bold focus:outline-none"
          />
          {!query && (
            <span
              className={`absolute left-8 right-2 top-1/2 -translate-y-1/2 ${CARD_NOTE} pointer-events-none select-none whitespace-nowrap overflow-hidden text-ellipsis`}
            >
              {/* The search pill is narrow on phones: a one-word hint stays on one line. */}
              <span className="sm:hidden">{SEARCH_SHORT_PLACEHOLDER}</span>
              {/* CIV-1567 (beta): a mode's new hint cross-fades with the old one. */}
              <span className="hidden sm:inline"><ModeCrossFadeText text={searchPlaceholder} enabled /></span>
            </span>
          )}
          {query !== '' && <SearchClearButton variant="bar" onClear={handleSearchClear} />}
        </div>
        </div>
        </div>

        {showLiveControl && (
          <ModeTab
            icon={<LiveIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            label={LIVE_TAB_LABEL} extra={liveAgencyCount} ariaLabel={LIVE_MAP_TITLE}
            active={liveTabOn} dimmed={!liveHere}
            onClick={() => liveHere ? setActiveApp(liveTabOn ? 'frequency' : 'live') : noteFor('Live')}
          />
        )}

        {showHistoryControl && (
          <ModeTab
            icon={<HistoryIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            label={HISTORY_BUTTON_LABEL} extra={historyExploreAgencyCount != null ? `${historyExploreAgencyCount}+` : undefined}
            ariaLabel={inHistory ? HISTORY_BUTTON_ACTIVE_LABEL : HISTORY_BUTTON_LABEL}
            active={inHistory} dimmed={!historyHere}
            onClick={() => historyHere ? setActiveApp(inHistory ? 'frequency' : 'history') : noteFor('History')}
            onWarm={historyHere ? preloadHistory : undefined}
          />
        )}

        {/* #1835 (Ryan, "1"): a line between the apps (Live, History) and Compare, which is a mode, on wider screens. */}
        {(showLiveControl || showHistoryControl) && compareOn && <span className={`hidden sm:block ${TOP_BAR_DIVIDER}`} aria-hidden="true" />}

        {/* Compare (beta) portals in here from Interval. Phones reach it from the filter panel. */}
        <div ref={viewTabsPortalRef} className="hidden sm:contents" />
        {/* Live and History have no compare view: keep the tab (as an icon); it opens Compare's own address on the map. */}
        {/* CIV-1567: Interval keeps its own tab mounted there instead, so it folds rather than being swapped. */}

        {/* Phones fold Live and History into one menu. Research is reached from the About page,
            not the map's top bar (#651). */}
        {(showLiveControl || showHistoryControl || showCompareControl) && !phoneSearchExpanded && (
          <>
            <span className={`sm:hidden ${TOP_BAR_DIVIDER}`} aria-hidden="true" />

            <div ref={appLinksRef} className="relative flex sm:hidden">
              <ModeTab
                variant="menu-trigger"
                label={liveTabOn ? LIVE_TAB_LABEL : inHistory ? HISTORY_BUTTON_LABEL : compareActive ? COMPARE_LABEL : MORE_LABEL}
                ariaLabel={MORE_APPS_LABEL}
                expanded={appLinksOpen}
                active={appLinksOpen || inHistory || inLive || compareActive}
                onClick={() => setAppLinksOpen(open => !open)}
                trailing={<ChevronDown className={`w-3.5 h-3.5 transition-transform ${appLinksOpen ? 'rotate-180' : ''}`} />}
              />
              {appLinksOpen && (
                <div className={`absolute top-10 right-0 ${FLOATING_CARD} min-w-48 p-1.5 flex flex-col gap-1 ${Z_MODAL_TOP}`}>
                  {showLiveControl && (
                    <ModeTab
                      variant="menu" icon={<LiveIcon className="w-3.5 h-3.5" aria-hidden="true" />}
                      label={LIVE_TAB_LABEL} extra={liveAgencyCount} active={liveTabOn} dimmed={!liveHere}
                      onClick={() => { if (liveHere) setActiveApp(liveTabOn ? 'frequency' : 'live'); else noteFor('Live'); setAppLinksOpen(false); }}
                    />
                  )}
                  {showHistoryControl && (
                    <ModeTab
                      onWarm={historyHere ? preloadHistory : undefined}
                      variant="menu" icon={<HistoryIcon className="w-3.5 h-3.5" aria-hidden="true" />}
                      label={HISTORY_BUTTON_LABEL} extra={historyExploreAgencyCount != null ? `${historyExploreAgencyCount}+` : undefined}
                      active={inHistory} dimmed={!historyHere}
                      onClick={() => { if (historyHere) setActiveApp(inHistory ? 'frequency' : 'history'); else noteFor('History'); setAppLinksOpen(false); }}
                    />
                  )}
                  <div ref={moreMenuPortalRef} className="contents" />
                </div>
              )}
            </div>
          </>
        )}

        </div>}
      </div>
      {/* Portal target for Interval's right header (FilterChips + Now + FilterPanel) */}
      <div ref={rightRef} className={`${phoneSearchExpanded ? 'hidden' : 'flex'} items-center gap-2 min-w-0 sm:flex-wrap sm:justify-end sm:self-start pointer-events-none [&>button]:pointer-events-auto`}>
        {/* CIV-449: on every phone width the search rests as a round button in the right group, just left of the
            filter button (Ryan, 2026-10-30), and opens into the box, which takes the whole bar while the other
            buttons step aside (#698). */}
        {phoneSearchCollapsed && !inResearch && (
          <button
            type="button"
            onClick={() => { setSearchFocused(true); requestAnimationFrame(() => searchInputRef.current?.focus()); }}
            aria-label={searchPlaceholder}
            className={TOP_BAR_ICON_BTN}
          >
            <Search className="w-4 h-4" />
          </button>
        )}
        {/* This group and the portal slot are click-through; only their buttons and what Interval portals in take clicks,
            so the empty space and the invisible filters in Live don't cover Live's own buttons under this bar (#1467). */}
        <div ref={headerPortalRef} className="flex items-center gap-2 min-w-0 sm:flex-wrap sm:justify-end pointer-events-none" />
        {/* The one Settings gear for the map and Studio alike: HeaderControls portals it here, after both chip rows,
            so the same button stays put while the chips around it fold. The negative margin cancels the row gap
            while it is folded away, as SettingsFold did inside the row. It takes clicks, which the group around it lets through. */}
        <div ref={settingsPortalRef} className="flex items-center -ml-2 pointer-events-auto" />
        <button
          type="button"
          onClick={toggleInfo}
          {...{ [PANEL_TOGGLE_ATTR]: ABOUT_PANEL_TOGGLE }}
          aria-label={ABOUT_ATLAS}
          aria-expanded={infoOpen}
          className={TOP_BAR_ICON_BTN}
        >
          <Info className="w-4 h-4" />
        </button>
      </div>
      </div>
  );
}
