import { BACK_PLACES, backLinkLabel } from '../../shared/backLinks';
import React, { useEffect, useState, useRef, useId } from 'react';
import { DROPDOWN_PANEL, dropdownAnim, Z_MODAL_BG, TRANSITION_SLOW } from '../styles';
import { FEATURES as BASE_FEATURES } from '../../shared/config';
import { PHONE_MEDIA_QUERY, phoneModeFlags, useMediaQuery } from '../hooks/useMediaQuery';
import type { FeedRefreshMeta } from '../../shared/feedRefresh';
import type { Agency } from '../App';
import { CLOSE_PLACES, closeLabel, EXPLAINERS, type HelpTopic, MEASUREMENTS_TITLE } from '../../shared/noticeCopy';
import { BUNCHING_LABEL, LATE_LABEL } from '../../shared/liveWording';
import { SourceCreditPage } from './SourceCredits';
import { PANEL_HEADER_BAR, PANEL_HEADER_TITLE, PanelBackButton, PanelCloseButton } from './ui/PanelHeader';
import { PAGE_NAMES } from '../../shared/pageNames';
import type { View } from './infoPanelTypes';
import { useInfoPanelAgencies } from './useInfoPanelAgencies';
import { useInfoPanelSources } from './useInfoPanelSources';
import InfoPanelHome from './InfoPanelHome';
import InfoPanelAgencies from './InfoPanelAgencies';
import InfoPanelAgencyDetail from './InfoPanelAgencyDetail';
import InfoPanelSources from './InfoPanelSources';
import InfoPanelExplainer from './InfoPanelExplainers';
import { InfoPanelMeasureBunching, InfoPanelMeasureLate, InfoPanelMeasurements } from './InfoPanelMeasures';

/** 'sources': About → Schedule sources, from the map's credit pill (CIV-461). */
export type Tab = 'about' | 'agencies' | 'history' | 'live' | 'sources';
export type InfoFeatureFilter = 'all' | 'live' | 'history';
import { ABOUT_PANEL_TOGGLE } from '../utils/cardLayer';
import { useCloseOnOutsideClick } from '../hooks/useCloseOnOutsideClick';
import { usePanelOpen } from '../hooks/usePanelOpen';
import { useDialogFocus } from '../hooks/useDialogFocus';
export type { HelpTopic };
/** What the help and agency views read about the agency they were opened from (HelpContext and OpenInfoOptions share it). */
type HelpDetails = {
  agencyName?: string;
  expDateStr?: string;
  /** N25 (CIV-1055): set when opened from the listing-ended notice; the panel shows its variant. */
  listingEndedDate?: string;
  /** Whether that date has arrived (agency-local): 'ended', else 'ends'. */
  listingEnded?: boolean;
  manualFeedSource?: boolean;
  lastRefreshedAt?: string;
  lastFeedCheckAt?: string;
  expiredFeedCheckCount?: number;
  expiredFeedCheckSince?: string;
  websiteUrl?: string;
  overrideNote?: string;
  /** CIV-4175: the agency's GitHub issue for its corrected data, the panel's Technical details link. */
  issueUrl?: string;
  /** E9 (CIV-1199): N12's full sentence, with its live values, as paragraph 1 (CIV-2896: never the card's short line). */
  filterNotice?: string;
  rolloutNotice?: string;
  /** E12 (CIV-3478): the LIVE_DIVERSIONS key whose service change the panel explains. */
  diversionKey?: string;
};
export type HelpContext = HelpDetails & { topic: HelpTopic };
export type OpenInfoOptions = HelpDetails & {
  featureFilter?: 'live' | 'history';
  helpTopic?: HelpTopic;
};
export type OpenInfoFn = (tab?: Tab, opts?: OpenInfoOptions) => void;

interface Props {
  open: boolean;
  onClose: () => void;
  agencies: Agency[];
  defaultTab?: Tab;
  featureFilter?: InfoFeatureFilter;
  helpContext?: HelpContext | null;
  feedRefreshMeta?: FeedRefreshMeta | null;
  onAgencySelect?: (slug: string) => void;
  onLiveRouteClick?: (slug: string, routeShortName: string) => void;
  layers?: Record<string, GeoJSON.FeatureCollection>;
  /** Inside Studio the menu is the same component with Studio's own text (CIV-1890). */
  inStudio?: boolean;
  /** Counts Studio's Learn more asks: each new count scrolls the About view to its Live part. */
  scrollToLive?: number;
}

function tabToView(tab: Tab): View {
  if (tab === 'about') return 'home';
  if (tab === 'sources') return 'sources';
  return 'agencies';
}

export default function InfoPanel({ open, onClose, agencies, defaultTab, featureFilter = 'all', helpContext, feedRefreshMeta, onAgencySelect, onLiveRouteClick, layers, inStudio = false, scrollToLive = 0 }: Props) {
  // History is not offered on phones, so its filter, badges and wording step aside there.
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  const FEATURES = { ...BASE_FEATURES, history: BASE_FEATURES.history && phoneModeFlags(isPhone).history };
  const [view, setView] = useState<View>('home');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const agencyList = useInfoPanelAgencies(agencies, open, FEATURES);
  const { setQuery, setRegionFilter, setAgencyFeatureFilters } = agencyList;
  const visible = usePanelOpen(open, onClose);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // CIV-6113: this panel is a modal dialog like FilterPanel's, so it carries the role and name and traps focus;
  // the name is whichever header title is showing (home's line or the current page's heading).
  const titleId = useId();
  useDialogFocus(panelRef, open);

  // Close on click outside the panel (allows background elements to receive hover/clicks); not on the header's (i) (CIV-5553).
  useCloseOnOutsideClick(open, panelRef, onClose, ABOUT_PANEL_TOGGLE);

  // #1751: a Live Learn more opens this panel on Measurements. App counts the asks (scrollToLive), since this panel loads only
  // on first open and would miss an event of its own (CIV-2021); a new ask wins over the tab the panel would otherwise open on,
  // whether the panel is opening now or already open (on any page of it).
  const liveAskSeen = useRef(0);
  useEffect(() => {
    if (open && scrollToLive && scrollToLive !== liveAskSeen.current) {
      liveAskSeen.current = scrollToLive;
      setView('measurements');
      return;
    }
    if (open) {
      setView(
        helpContext?.topic === 'outdated-schedule' ? 'outdated-schedule'
        : helpContext?.topic === 'new-schedule-data' ? 'new-schedule-data'
        : helpContext?.topic === 'corrected-data' ? 'corrected-data'
        : helpContext?.topic === 'beta-rollout' ? 'beta-rollout'
        : helpContext?.topic === 'route-data-quality' ? 'route-data-quality'
        : helpContext?.topic === 'no-route-shape' ? 'no-route-shape'
        : helpContext?.topic === 'edge-gap-allowance' ? 'edge-gap-allowance'
        : helpContext?.topic === 'weekday-variation' ? 'weekday-variation'
        : helpContext?.topic === 'route-rating' ? 'route-rating'
        : helpContext?.topic === 'official-data' ? 'official-data'
        : helpContext?.topic === 'late-limit' ? 'late-limit'
        : helpContext?.topic === 'service-change' ? 'service-change'
        : helpContext?.topic === 'temporary-schedule' ? 'temporary-schedule'
        : tabToView(defaultTab ?? 'about'),
      );
      setAgencyFeatureFilters(featureFilter === 'all' ? new Set() : new Set([featureFilter]));
      setSelectedSlug(null);
    } else {
      setQuery(''); setRegionFilter(new Set()); setSelectedSlug(null); setAgencyFeatureFilters(new Set());
    }
  }, [open, defaultTab, featureFilter, helpContext, scrollToLive, setQuery, setRegionFilter, setAgencyFeatureFilters]);

  const sources = useInfoPanelSources(agencies, FEATURES.live, open, view, setView);
  const { openCredit } = sources;

  useEffect(() => {
    if (view === 'agencies') {
      const id = setTimeout(() => searchInputRef.current?.focus(), 150);
      return () => clearTimeout(id);
    }
  }, [view]);

  const selectedAgency = selectedSlug ? agencies.find(a => a.slug === selectedSlug) : null;

  if (!open) return null;

  // Current page title (not the back destination — back is the arrow alone)
  const headerTitle =
    view === 'agencies' ? PAGE_NAMES.agencies
    : view === 'agency-detail' ? selectedAgency?.name ?? ''
    : view in EXPLAINERS ? EXPLAINERS[view as HelpTopic].title
    : view === 'sources' ? BACK_PLACES.sources
    // The row's own words (name · place), so the many "BC Transit" pages say which one.
    : view === 'source-credit' ? (openCredit ? [openCredit.label.primary, openCredit.label.secondary].filter(Boolean).join(' · ') : '')
    : view === 'measurements' ? MEASUREMENTS_TITLE
    : view === 'measure-bunching' ? BUNCHING_LABEL
    : view === 'measure-late' ? LATE_LABEL
    : null;

  return (
    <div className={`fixed inset-0 ${Z_MODAL_BG} pointer-events-none`}>
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`${DROPDOWN_PANEL} ${dropdownAnim(visible)} pointer-events-auto`}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`${PANEL_HEADER_BAR} relative overflow-hidden`}>
          {/* Home title */}
          <div 
            className={`absolute inset-y-0 left-5 right-12 flex items-center transition-all ${TRANSITION_SLOW} ${
              view === 'home' ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-4 pointer-events-none'
            }`}
          >
            {/* The panel's one name, the same words as the buttons that open it and the back links to it (page-names refactor). */}
            <p id={view === 'home' ? titleId : undefined} className="text-sm font-black text-[var(--text-primary)]">{PAGE_NAMES.aboutPage}</p>
          </div>

          {/* Back (arrow only) + current page title. Inert while hidden, so its button can't be tabbed to (CIV-6113). */}
          <div
            inert={view === 'home'}
            className={`absolute inset-y-0 left-5 right-12 flex items-center gap-1.5 transition-all ${TRANSITION_SLOW} ${
              view !== 'home' ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-4 pointer-events-none'
            }`}
          >
            <PanelBackButton
              onClick={() => {
                if (view === 'agency-detail') setView('agencies');
                else if (view === 'measure-bunching' || view === 'measure-late') setView('measurements');
                else if (view === 'source-credit') setView('sources');
                else setView('home');
              }}
              label={backLinkLabel(view === 'agency-detail' ? BACK_PLACES.agencies : view === 'measure-bunching' || view === 'measure-late' ? MEASUREMENTS_TITLE : view === 'source-credit' ? BACK_PLACES.sources : BACK_PLACES.aboutAtlas)}
            />
            <h2 id={view !== 'home' ? titleId : undefined} className={`${PANEL_HEADER_TITLE} truncate min-w-0`}>
              {headerTitle}
            </h2>
          </div>

          <div className="flex-1" />
          <PanelCloseButton onClick={onClose} className="z-10" label={closeLabel(CLOSE_PLACES.aboutAtlas)} />
        </div>

        {/* Content View Container */}
        <div className="flex-1 overflow-hidden relative">
          {view === 'home' && (
            <InfoPanelHome inStudio={inStudio} FEATURES={FEATURES} totalLiveAgencies={agencyList.totalLiveAgencies} totalHistoryExploreAgencies={agencyList.totalHistoryExploreAgencies} setView={setView} />
          )}

          {view === 'agencies' && (
            <InfoPanelAgencies list={agencyList} FEATURES={FEATURES} searchInputRef={searchInputRef} onAgencySelect={onAgencySelect} onClose={onClose} />
          )}

          {view === 'measurements' && <InfoPanelMeasurements setView={setView} />}

          {view === 'measure-late' && <InfoPanelMeasureLate inStudio={inStudio} agencies={agencies} />}

          {view === 'measure-bunching' && <InfoPanelMeasureBunching />}

          {view === 'sources' && <InfoPanelSources sources={sources} feedRefreshMeta={feedRefreshMeta} setView={setView} />}

          {view === 'source-credit' && openCredit && (
            <div className="h-full overflow-y-auto px-5 py-4">
              <SourceCreditPage credit={openCredit} />
            </div>
          )}

          <InfoPanelExplainer view={view} helpContext={helpContext} agencies={agencies} />

          {view === 'agency-detail' && (
            <InfoPanelAgencyDetail selectedSlug={selectedSlug} selectedAgency={selectedAgency} liveBySlug={agencyList.liveBySlug} historyBySlug={agencyList.historyBySlug}
              onAgencySelect={onAgencySelect} onLiveRouteClick={onLiveRouteClick} onClose={onClose} />
          )}
        </div>
      </div>
    </div>
  );
}
