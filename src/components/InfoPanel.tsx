import { BACK_PLACES, backLinkLabel } from '../../shared/backLinks';
import { agencyGroupName, groupAgencies, groupHome } from '../../shared/agencyGroups';
import AppLink from './ui/AppLink';
import { shortDate } from '../../shared/dateText';
import { mailto } from '../../shared/contact';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import { LiveIcon } from '../apps/live/components/LiveIcon';
import { DROPDOWN_PANEL, dropdownAnim, AGENCY_LIST_FILTERS, PILL_SCROLL_ROW, Z_MODAL_BG, TRANSITION_SLOW } from '../styles';
import Pill from './ui/Pill';
import LinkCard from './ui/LinkCard';
import Tag from './ui/Tag';
import PanelEmpty from './ui/PanelEmpty';
import { LIVE_AGENCY_SLUGS, LIVE_POLLING_ROUTES } from '../../shared/livePollingConfig';
import { FEATURES as BASE_FEATURES } from '../../shared/config';
import { PHONE_MEDIA_QUERY, phoneModeFlags, useMediaQuery } from '../hooks/useMediaQuery';
import { nameCase, routeShortLabel } from '../../shared/format';
import { agencyNames } from '../../shared/agencyName';
import { feedRefreshCountdownLabel, type FeedRefreshMeta } from '../../shared/feedRefresh';
import { agencyQualifiesForHistory, agencyQualifiesForHistoryExplore } from '../../shared/historyEligibility';
import { countOf } from '../../shared/overflowText';
import { coverageAgenciesText, coverageCountriesText } from '../../shared/atlasCoverage';
import type { Agency } from '../App';
import { isAgencyFeedExpired } from '../../shared/feedAvailability';
import { trackEvent } from '../lib/analytics';
import { OutboundLink } from './OutboundLink';
import { AGENCY_NO_LIVE_OR_HISTORY, historyCoversText, SEARCH_AGENCIES_PLACEHOLDER, routeRatingLead, DOCS_PAGE_TITLE, CLOSE_PLACES, closeLabel, REPORT_A_PROBLEM, TECHNICAL_DETAILS_LABEL, betaRolloutLead, EDGE_GAP_ALLOWANCE_LEAD, EXPIRED_FEED_EXPLANATION, expiredFeedCheckHistory, expiredFeedPanelLead, EXPLAINER_LAYOUT, EXPLAINER_PIECES, EXPLAINERS, type ExplainerLayoutKey, type ExplainerLink, type HelpTopic, listingEndedPanelLead, newScheduleDataLead, officialDataLead, NO_AGENCIES_MATCH, NO_ROUTE_SHAPE_LEAD, pieceText, PRIVACY_SETTINGS_TITLE, ROUTE_DATA_QUALITY_LEAD, WEEKDAY_VARIATION_LEAD, LATE_LIMIT_LEAD, serviceChangeLead, serviceChangeP2, serviceChangeP3After, VIEW_ON_MAP, HISTORY_TAG, LIVE_TAG, FEEDBACK_LABEL, clearAgencyFiltersTitle, SOURCES_LEAD, SOURCES_FALLBACK, SOURCES_CREDITS_HEADING, SOURCES_ON_SCREEN_CHIP, STUDIO_ABOUT_LEAD, MEASUREMENTS_TITLE } from '../../shared/noticeCopy';
import { BUNCHING_LABEL, LATE_LABEL, STUDIO_ROUTE_PANEL_PENDING, lateOwnLimitSentence, onTimeWindowWords } from '../../shared/liveWording';
import LiveMapKey from '../apps/live/components/LiveMapKey';
import { getSavedStudioAgency } from '../utils/studioAgency';
import { agencySentenceStart } from '../../shared/agencyArticle';
import RegionFilterPills from './RegionFilterPills';
import ListRow from './ui/ListRow';
import SourceCredits, { SourceCreditPage, useSourceCredits } from './SourceCredits';
import { sourceCreditId, useSourcesFocus } from '../utils/sourcesFocus';
import { AgencyList, AgencyListRow, AgencyRegionSection } from './ui/AgencyList';
import { compareAgencyName, compareRegion } from '../utils/sortCompare';
import { PANEL_HEADER_BAR, PANEL_HEADER_TITLE, PANEL_PARAGRAPH_GAP, PanelBackButton, PanelCloseButton } from './ui/PanelHeader';
import SearchBox from './ui/SearchBox';
import { agencyMatchesQuery } from '../utils/agencySearch';
import { DOCS_PATH, PRIVACY_PATH, TERMS_PATH } from '../../shared/pagePaths';
import { PAGE_NAMES } from '../../shared/pageNames';
import { loadHistoryConfig } from '../utils/historyConfig';

interface HistoryAgencySummary { slug: string; name: string; region: string; routes: unknown[] }

type View = 'home' | 'agencies' | 'agency-detail' | 'outdated-schedule' | 'new-schedule-data' | 'corrected-data' | 'beta-rollout' | 'route-data-quality' | 'no-route-shape' | 'edge-gap-allowance' | 'weekday-variation' | 'route-rating' | 'official-data' | 'late-limit' | 'service-change' | 'sources' | 'source-credit' | 'measurements' | 'measure-bunching' | 'measure-late';
/** 'sources': About → Schedule sources, from the map's credit pill (CIV-461). */
export type Tab = 'about' | 'agencies' | 'history' | 'live' | 'sources';
export type InfoFeatureFilter = 'all' | 'live' | 'history';
type AgencyListFilter = InfoFeatureFilter | 'outdated';
import { LIVE_DIVERSIONS } from '../../shared/liveDashboard';
import { isInCardLayer } from '../utils/cardLayer';
import { usePanelOpen } from '../hooks/usePanelOpen';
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

export function liveRouteLabel(r: { displayRouteShortName: string; displayName?: string }): string {
  if (r.displayName) return nameCase(r.displayName, 'route');
  return routeShortLabel(r.displayRouteShortName);
}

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

/** One explainer: its own paragraph 1, then the pieces its layout names (EXPLAINER_LAYOUT), then their links. */
function ExplainerBody({ layout, lead, p2After = '', p3After = '', helpContext }: { layout: ExplainerLayoutKey; lead: string; p2After?: string; /** Words after paragraph 3's piece (E12's stored-diversion sentences). */ p3After?: string; helpContext?: HelpContext | null }) {
  const { p2, p3 } = EXPLAINER_LAYOUT[layout];
  const last: { text: string; links?: readonly ExplainerLink[]; needsWebsite?: boolean } | null = p3 ? EXPLAINER_PIECES[p3] : null;
  const showLast = !!last && (!last.needsWebsite || !!helpContext?.websiteUrl);
  const link = (kind: ExplainerLink) => {
    if (kind === 'agency-website') return helpContext?.websiteUrl
      ? <LinkCard key={kind} as={OutboundLink} href={helpContext.websiteUrl} kind="agency_website" icon="external">Check current schedules</LinkCard>
      : null;
    // CIV-4175: under "report it below", the agency's own issue, where it has one (only the corrected-data panel is given one).
    // CIV-4648 (Ryan picked 1): issues are private now (Atlas-Internal), so only the dev build shows the link; visitors
    // keep the correction notice itself.
    if (kind === 'technical-details') return import.meta.env.DEV && helpContext?.issueUrl
      ? <LinkCard key={kind} as={OutboundLink} href={helpContext.issueUrl} kind="data_issue" icon="external">{TECHNICAL_DETAILS_LABEL}</LinkCard>
      : null;
    const data = kind === 'report-data';
    return (
      <LinkCard key={kind} href={mailto(`Atlas ${data ? 'data' : 'schedule'} feedback`)}
        onClick={() => trackEvent('feedback_opened', { source: data ? 'info_panel_data' : 'info_panel_schedule' })} icon="mail">{REPORT_A_PROBLEM}</LinkCard>
    );
  };
  return (
    <div className={`h-full overflow-y-auto px-5 py-4 ${PANEL_PARAGRAPH_GAP}`}>
      {lead && <p className="text-xs text-[var(--text-primary)] leading-relaxed">{lead}</p>}
      <p className="text-xs text-[var(--text-dim)] leading-relaxed">{[...p2.map(pieceText), p2After].filter(Boolean).join(' ')}</p>
      {showLast && <p className="text-xs text-[var(--text-dim)] leading-relaxed">{[last.text, p3After].filter(Boolean).join(' ')}</p>}
      {showLast && last.links?.map(link)}
    </div>
  );
}



export default function InfoPanel({ open, onClose, agencies, defaultTab, featureFilter = 'all', helpContext, feedRefreshMeta, onAgencySelect, onLiveRouteClick, layers, inStudio = false, scrollToLive = 0 }: Props) {
  // History is not offered on phones, so its filter, badges and wording step aside there.
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  const FEATURES = { ...BASE_FEATURES, history: BASE_FEATURES.history && phoneModeFlags(isPhone).history };
  const [view, setView] = useState<View>('home');
  // E12 (CIV-3478): the explainer names the agency in full ("Toronto Transit Commission"), from the agency list, never typed.
  const serviceChangeAgency = helpContext?.diversionKey ? agencies.find(a => a.slug === helpContext.diversionKey!.split('::')[0])?.name : undefined;
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  /** CIV-3119: the agency whose credit page Sources has open. */
  const [creditSlug, setCreditSlug] = useState<string | null>(null);
  // CIV-3142: the agencies credited on screen when Sources opened from the map's "and N other agencies"; null shows all.
  const [onMapSlugs, setOnMapSlugs] = useState<readonly string[] | null>(null);
  const [query, setQuery] = useState('');
  // CIV-3143 (Ryan picked "1": "add the same search box the agency list already uses, filtering by agency or city"): Sources' own box.
  const [sourcesQuery, setSourcesQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState<Set<string>>(() => new Set());
  const [agencyFeatureFilters, setAgencyFeatureFilters] = useState<Set<AgencyListFilter>>(() => new Set());
  const visible = usePanelOpen(open, onClose);
  const [historyAgencies, setHistoryAgencies] = useState<HistoryAgencySummary[] | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!FEATURES.history || historyAgencies || !open) return;
    // The one shared fetch History itself uses (CIV-2976 D11): fetched once, an HTTP error is a failure.
    loadHistoryConfig()
      .then((d: HistoryAgencySummary[]) => setHistoryAgencies(d))
      .catch(() => setHistoryAgencies([]));
  }, [historyAgencies, open, FEATURES.history]);

  // Close on click outside the panel (allows background elements to receive hover/clicks)
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node) && !isInCardLayer(e.target)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, onClose]);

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
        : tabToView(defaultTab ?? 'about'),
      );
      setAgencyFeatureFilters(featureFilter === 'all' ? new Set() : new Set([featureFilter]));
      setSelectedSlug(null);
    } else {
      setQuery(''); setSourcesQuery(''); setRegionFilter(new Set()); setSelectedSlug(null); setAgencyFeatureFilters(new Set()); setOnMapSlugs(null);
    }
  }, [open, defaultTab, featureFilter, helpContext, scrollToLive]);

  // CIV-461: a name in the map's credit pill opens Schedule sources at that agency's credit (CIV-3119: its own page).
  const sourcesFocus = useSourcesFocus();
  const credits = useSourceCredits(agencies, FEATURES.live);
  const sourcesAskSeen = useRef(0);
  useEffect(() => {
    if (!sourcesFocus.n || !open || sourcesFocus.n === sourcesAskSeen.current) return;
    sourcesAskSeen.current = sourcesFocus.n;
    const known = sourcesFocus.slug && credits.some(c => c.slug === sourcesFocus.slug);
    setCreditSlug(known ? sourcesFocus.slug : null);
    setOnMapSlugs(!known && sourcesFocus.onMap?.length ? sourcesFocus.onMap : null);
    setView(known ? 'source-credit' : 'sources');
  }, [sourcesFocus, open, credits]);
  const openCredit = credits.find(c => c.slug === creditSlug) ?? null;
  // CIV-3143: Sources' credits by the agency list's own search (name, slug or city), or the credit's own name where it has no agency.
  const shownCredits = useMemo(() => credits.filter(c => {
    if (onMapSlugs && !onMapSlugs.includes(c.slug)) return false;
    const a = agencies.find(x => x.slug === c.slug);
    return a ? agencyMatchesQuery(a, sourcesQuery) : agencyMatchesQuery({ name: [c.label.primary, c.label.secondary].filter(Boolean).join(' '), slug: c.slug }, sourcesQuery);
  }), [credits, agencies, sourcesQuery, onMapSlugs]);
  // Back from a credit page lands on that agency's row, not the top of the list.
  useEffect(() => {
    if (view !== 'sources' || !creditSlug) return;
    const t = window.setTimeout(() => document.getElementById(sourceCreditId(creditSlug))?.scrollIntoView?.({ block: 'center' }), 0);
    return () => window.clearTimeout(t);
  }, [view, creditSlug]);

  useEffect(() => {
    if (view === 'agencies') {
      const id = setTimeout(() => searchInputRef.current?.focus(), 150);
      return () => clearTimeout(id);
    }
  }, [view]);

  // CIV-1691: the agencies with live buses, from the one list in livePollingConfig.
  const liveBySlug = useMemo(() => new Set(LIVE_AGENCY_SLUGS), []);

  const historyBySlug = useMemo(() => {
    const map = new Map<string, HistoryAgencySummary>();
    for (const a of historyAgencies ?? []) {
      if (agencyQualifiesForHistory(a as any)) map.set(a.slug, a);
    }
    return map;
  }, [historyAgencies]);

  const totalHistoryExploreAgencies = useMemo(
    () => (historyAgencies ?? []).filter(a => agencyQualifiesForHistoryExplore(a as any)).length,
    [historyAgencies],
  );

  const regionsInScope = useMemo(() => {
    const seen = new Set<string>();
    for (const a of agencies) {
      if (agencyFeatureFilters.size > 0 && ![...agencyFeatureFilters].some(filter =>
        (filter === 'live' && liveBySlug.has(a.slug))
        || (filter === 'history' && historyBySlug.has(a.slug))
        || (filter === 'outdated' && isAgencyFeedExpired(a))
      )) continue;
      seen.add(a.region ?? 'Other');
    }
    return [...seen].sort(compareRegion);
  }, [agencies, agencyFeatureFilters, liveBySlug, historyBySlug]);

  useEffect(() => {
    if (regionFilter.size === 0) return;
    const next = new Set([...regionFilter].filter(r => regionsInScope.includes(r)));
    if (next.size !== regionFilter.size) setRegionFilter(next);
  }, [regionFilter, regionsInScope]);

  const filtered = useMemo(() => {
    return agencies.filter(a => {
      if (agencyFeatureFilters.size > 0 && ![...agencyFeatureFilters].some(filter =>
        (filter === 'live' && liveBySlug.has(a.slug))
        || (filter === 'history' && historyBySlug.has(a.slug))
        || (filter === 'outdated' && isAgencyFeedExpired(a))
      )) return false;
      if (regionFilter.size > 0 && !regionFilter.has(a.region ?? 'Other')) return false;
      return agencyMatchesQuery(a, query);
    });
  }, [agencies, query, regionFilter, agencyFeatureFilters, liveBySlug, historyBySlug]);

  const byRegion = useMemo(() => {
    // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds are one row under its name, opening its
    // home feed.
    const map = new Map<string, Array<Agency & { memberSlugs: string[] }>>();
    for (const g of groupAgencies(filtered)) {
      const home = groupHome(g);
      const a = { ...home, name: agencyGroupName(g, x => x.name), ...(g.parent ? { nameQualifier: undefined } : {}), memberSlugs: g.members.map(m => m.slug) };
      const r = a.region ?? 'Other';
      if (!map.has(r)) map.set(r, []);
      map.get(r)!.push(a);
    }
    // index.json is hand-ordered (Ontario first, etc.) — browse list should be alpha
    for (const list of map.values()) {
      list.sort((a, b) => compareAgencyName(a.name, b.name) || a.slug.localeCompare(b.slug));
    }
    return new Map([...map.entries()].sort(([a], [b]) => compareRegion(a, b)));
  }, [filtered]);

  const totalLiveAgencies = liveBySlug.size;
  const agencyFilterOptions: Array<[AgencyListFilter, string]> = [
    ['all', 'All'],
    ...(FEATURES.live ? [['live', LIVE_TAG] as [AgencyListFilter, string]] : []),
    ...(FEATURES.history ? [['history', HISTORY_TAG] as [AgencyListFilter, string]] : []),
    ...(FEATURES.outdatedFilter ? [['outdated', 'Outdated'] as [AgencyListFilter, string]] : []),
  ];

  const selectedAgency = selectedSlug ? agencies.find(a => a.slug === selectedSlug) : null;
  const selectedLiveRoutes = selectedSlug && liveBySlug.has(selectedSlug) ? LIVE_POLLING_ROUTES.filter(r => r.slug === selectedSlug) : [];
  const selectedHistory = selectedSlug ? historyBySlug.get(selectedSlug) : null;

  const historyYearsText = useMemo(() => {
    if (!selectedHistory?.routes) return '';
    const yearsSet = new Set<number>();
    for (const r of selectedHistory.routes as any[]) {
      for (const s of r.snapshots ?? []) {
        if (s.year) yearsSet.add(s.year);
      }
    }
    const years = [...yearsSet].sort((a, b) => a - b);
    if (years.length === 0) return '';
    if (years.length === 1) return `in ${years[0]}`;
    return `from ${years[0]} to ${years[years.length - 1]}`;
  }, [selectedHistory]);

  if (!open) return null;

  // Current page title (not the back destination — back is the arrow alone)
  // CIV-3171: the agency whose late limit the Late page shows: Studio's own (Live's Learn more opens it there).
  const lateSlug = inStudio ? getSavedStudioAgency() : null;
  const lateAgency = lateSlug ? agencies.find(a => a.slug === lateSlug) : undefined;
  const lateWindow = lateSlug ? onTimeWindowWords(lateSlug) : null;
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
            <p className="text-sm font-black text-[var(--text-primary)]">{PAGE_NAMES.aboutPage}</p>
          </div>

          {/* Back (arrow only) + current page title */}
          <div 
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
            <h2 className={`${PANEL_HEADER_TITLE} truncate min-w-0`}>
              {headerTitle}
            </h2>
          </div>

          <div className="flex-1" />
          <PanelCloseButton onClick={onClose} className="z-10" label={closeLabel(CLOSE_PLACES.aboutAtlas)} />
        </div>

        {/* Content View Container */}
        <div className="flex-1 overflow-hidden relative">
          {view === 'home' && (
            <div className="h-full flex flex-col min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
              {inStudio ? (
                <p className="text-xs text-[var(--text-primary)] leading-relaxed">{STUDIO_ABOUT_LEAD}</p>
              ) : (
                <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                A transit atlas covering agencies across {coverageCountriesText()}.
                </p>
              )}

              <div>
                <p className="text-xs font-bold text-[var(--text-muted)] mb-2">Data</p>
                {!inStudio && <p className="text-xs text-[var(--text-dim)] leading-relaxed mb-3">
                  Covering {coverageAgenciesText()} transit agencies.
                  {FEATURES.live && FEATURES.history && ` See live vehicle positions on ${totalLiveAgencies}, or check History on ${totalHistoryExploreAgencies}+ agencies.`}
                  {FEATURES.live && !FEATURES.history && ` See live vehicle positions on ${totalLiveAgencies}.`}
                  {!FEATURES.live && FEATURES.history && ` Check History on ${totalHistoryExploreAgencies}+ agencies.`}
                </p>}
                <div className="space-y-2">
                  {!inStudio && <LinkCard as="button"
                    onClick={() => setView('agencies')} icon="chevron">Browse agencies</LinkCard>}
                  <LinkCard as="button"
                    onClick={() => setView('sources')} icon="chevron">Schedule sources</LinkCard>
                  {(inStudio || FEATURES.live || FEATURES.liveReports) && <LinkCard as="button"
                    onClick={() => setView('measurements')} icon="chevron">{MEASUREMENTS_TITLE}</LinkCard>}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold text-[var(--text-muted)] mb-2">{FEEDBACK_LABEL}</p>
                <LinkCard href={mailto('Atlas Feedback')}
                  onClick={() => { trackEvent('contact_opened'); trackEvent('feedback_opened', { source: 'info_panel' }); }} icon="mail">Contact us</LinkCard>
              </div>

              <div>
                <p className="text-xs font-bold text-[var(--text-muted)] mb-2">Privacy</p>
                <LinkCard as="button" onClick={() => window.dispatchEvent(new Event('atlas:privacy-settings'))}>{PRIVACY_SETTINGS_TITLE}</LinkCard>
              </div>

            </div>
              {/* Pinned to the panel's bottom edge, below the scrolling content. */}
              <div className="shrink-0 border-t border-[var(--border-primary)] px-5 py-3 text-xs text-[var(--text-dim)]" data-testid="info-panel-footer">
                {/* CIV-3178 (Ryan, 2026-11-28, picked 1: "when possible, this should be on one line"): one line,
                    "Docs · Terms · Privacy · © 2026 Civic Minds", with no full stop; on a phone the © line wraps under the links. */}
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <AppLink to={DOCS_PATH} className="hover:text-[var(--accent)] hover:underline">{DOCS_PAGE_TITLE}</AppLink>
                  <span aria-hidden="true">·</span>
                  <AppLink to={TERMS_PATH} className="hover:text-[var(--accent)] hover:underline">{PAGE_NAMES.termsLink}</AppLink>
                  <span aria-hidden="true">·</span>
                  <AppLink to={PRIVACY_PATH} className="hover:text-[var(--accent)] hover:underline">{PAGE_NAMES.privacyLink}</AppLink>
                  <span aria-hidden="true" className="max-sm:hidden">·</span>
                  <span className="max-sm:basis-full whitespace-nowrap">© {new Date().getFullYear()} Civic Minds</span>
                </div>
              </div>
            </div>
          )}

          {view === 'agencies' && (
            <div className="flex flex-col h-full min-h-0 overflow-hidden">
              <div className={AGENCY_LIST_FILTERS}>
                <SearchBox inputRef={searchInputRef} value={query} onChange={setQuery} placeholder={SEARCH_AGENCIES_PLACEHOLDER} />
                <div className={PILL_SCROLL_ROW} style={{ scrollbarWidth: 'none' }}>
                  {agencyFilterOptions.map(([id, label]) => {
                    const on = id === 'all' ? agencyFeatureFilters.size === 0 : agencyFeatureFilters.has(id);
                    return (
                      <Pill
                        key={id}
                        tone="glass"
                        onClick={() => setAgencyFeatureFilters(current => {
                          if (id === 'all') return new Set();
                          const next = new Set(current);
                          if (next.has(id)) next.delete(id);
                          else next.add(id);
                          return next;
                        })}
                        selected={on}
                        title={id === 'all' ? clearAgencyFiltersTitle(agencyFilterOptions.filter(([f]) => f !== 'all').map(([, l]) => l)) : 'Combine with other filters'}
                        className="shrink-0"
                      >
                        {label}
                      </Pill>
                    );
                  })}
                  {regionsInScope.length > 0 && (
                    <span className="w-px h-3.5 shrink-0 bg-[var(--border-primary)] mx-0.5" aria-hidden />
                  )}
                  <RegionFilterPills
                    regions={regionsInScope}
                    selectedRegions={regionFilter}
                    setSelectedRegions={setRegionFilter}
                    includeAll={false}
                  />
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                {byRegion.size === 0 ? (
                  <PanelEmpty>{NO_AGENCIES_MATCH}</PanelEmpty>
                ) : (
                  <AgencyList>
                    {[...byRegion.entries()].map(([region, list]) => (
                      <AgencyRegionSection key={region} region={region}>
                        {list.map(a => {
                          const hasLive = a.memberSlugs.some(slug => liveBySlug.has(slug));
                          const hasHistory = a.memberSlugs.some(slug => historyBySlug.has(slug));
                          // The active status filter already explains why these rows are present.
                          // Repeating that same status on every row makes the filter feel inactive.
                          const showLiveBadge = FEATURES.live && hasLive && !agencyFeatureFilters.has('live');
                          const showHistoryBadge = FEATURES.history && hasHistory && !agencyFeatureFilters.has('history');
                          const { primary, secondary } = agencyNames({ name: a.name, cities: a.cities, displayArea: a.displayArea, nameQualifier: a.nameQualifier }).list;
                          const listLabel = secondary ? `${primary} · ${secondary}` : primary;
                          return (
                            <AgencyListRow
                              key={a.slug}
                              primary={primary}
                              secondary={secondary}
                              title={listLabel}
                              onClick={() => { onAgencySelect?.(a.slug); onClose(); }}
                              tags={(showLiveBadge || showHistoryBadge) ? (
                                <>
                                  {/* CIV-1691 (Ryan): one plain "Live" tag; no "Full live" / "Partial live" wording. */}
                                  {showLiveBadge && <Tag>{LIVE_TAG}</Tag>}
                                  {showHistoryBadge && <Tag>{HISTORY_TAG}</Tag>}
                                </>
                              ) : undefined}
                            />
                          );
                        })}
                      </AgencyRegionSection>
                    ))}
                  </AgencyList>
                )}
              </div>
            </div>
          )}

          {view === 'measurements' && (
            // #1751: Live's definitions, moved here from About's Live part; Live's Learn more opens this page.
            <div className="h-full overflow-y-auto px-5 py-4 space-y-2" data-testid="measurements">
              <LinkCard as="button" onClick={() => setView('measure-bunching')} icon="chevron">{BUNCHING_LABEL}</LinkCard>
              {/* CIV-3171 (Ryan, 2026-11-28, picked 1; "Just "Late" no Late 5+ mins I think"): Live's late key lives here, in place of
                  Studio Live's bottom pill, built like the Bunching row. */}
              <LinkCard as="button" onClick={() => setView('measure-late')} icon="chevron">{LATE_LABEL}</LinkCard>
            </div>
          )}

          {view === 'measure-late' && (
            // CIV-3171: the key the bottom pill opened (its limit and colour steps), at Studio's agency's own limit where it
            // publishes one; then that limit in words, or the 30-second buffer sentence for Atlas's own 5½ min.
            <div className="h-full overflow-y-auto px-5 py-4 space-y-3">
              <LiveMapKey measure="late" variant="card" window={lateWindow} />
              <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                {lateWindow?.onTimeWindowPublished && lateAgency ? lateOwnLimitSentence(agencySentenceStart(agencyNames({ name: lateAgency.name, cities: lateAgency.cities, displayArea: lateAgency.displayArea, nameQualifier: lateAgency.nameQualifier }).name), lateWindow) : LATE_LIMIT_LEAD}
              </p>
            </div>
          )}

          {view === 'measure-bunching' && (
            <div className="h-full overflow-y-auto px-5 py-4 space-y-2">
              <p className="text-xs text-[var(--text-primary)] leading-relaxed">{STUDIO_ROUTE_PANEL_PENDING.bunchingAbout()}</p>
            </div>
          )}

          {view === 'sources' && (
            <div className="flex flex-col h-full min-h-0 overflow-hidden">
              {/* CIV-4680 (Ryan): the search stays pinned at the top, in the Agencies list's own filter bar. */}
              <div className={AGENCY_LIST_FILTERS}>
                <SearchBox value={sourcesQuery} onChange={setSourcesQuery} placeholder={SEARCH_AGENCIES_PLACEHOLDER}
                  chip={onMapSlugs ? { label: SOURCES_ON_SCREEN_CHIP, onClear: () => setOnMapSlugs(null) } : undefined} />
              </div>
              <div className={`flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4 ${PANEL_PARAGRAPH_GAP}`}>
              <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                {SOURCES_LEAD}
              </p>
              {/* CIV-3119 (Ryan: "being at teh bottom of the 200 item list is not ideal"): with the intro, above the list. */}
              <p className="text-xs text-[var(--text-dim)] leading-relaxed">
                {feedRefreshCountdownLabel(feedRefreshMeta)}
              </p>
              <p className="text-xs text-[var(--text-dim)] leading-relaxed">
                {SOURCES_FALLBACK}
              </p>
              {/* CIV-4679 (Ryan picked 1): Transitland's link is gone; no agency's schedule comes from it. */}
              <LinkCard href="https://mobilitydatabase.org/"
                target="_blank"
                rel="noopener noreferrer" icon="external">Mobility Database</LinkCard>
              {/* CIV-461: each agency whose data licence requires credit, and MBTA's MassDOT credit where Live is on: one pill each. */}
              <p className="text-xs text-[var(--text-primary)] leading-relaxed">{SOURCES_CREDITS_HEADING}</p>
              {shownCredits.length === 0
                ? <PanelEmpty>{NO_AGENCIES_MATCH}</PanelEmpty>
                : <SourceCredits credits={shownCredits} onOpen={slug => { setCreditSlug(slug); setView('source-credit'); }} />}
              {/* CIV-2084: when Live's figures were built is in the Live status pill's hover now, not here. */}
              </div>
            </div>
          )}

          {view === 'source-credit' && openCredit && (
            <div className="h-full overflow-y-auto px-5 py-4">
              <SourceCreditPage credit={openCredit} />
            </div>
          )}

          {/* Explainers (CIV-1061): paragraph 1 is each one's own; paragraphs 2 and 3 are shared pieces. */}
          {view === 'outdated-schedule' && (() => {
            const checkHistory = expiredFeedCheckHistory({
              count: helpContext?.expiredFeedCheckCount,
              since: helpContext?.expiredFeedCheckSince,
            });
            return (
              // E1, N25 version (Ryan, CIV-1051): its own paragraph 1, then N2's paragraphs 2 and 3.
              <ExplainerBody
                layout={!helpContext?.listingEndedDate && helpContext?.manualFeedSource ? 'outdated-schedule-manual' : 'outdated-schedule'}
                lead={helpContext?.listingEndedDate
                  ? listingEndedPanelLead(helpContext.agencyName ?? 'This agency', helpContext.listingEndedDate, helpContext.listingEnded ?? true)
                  : helpContext?.agencyName ? expiredFeedPanelLead(helpContext.agencyName, helpContext.expDateStr) : EXPIRED_FEED_EXPLANATION}
                p2After={helpContext?.agencyName || helpContext?.listingEndedDate ? checkHistory : ''}
                helpContext={helpContext}
              />
            );
          })()}
          {view === 'edge-gap-allowance' && <ExplainerBody layout="edge-gap-allowance" lead={EDGE_GAP_ALLOWANCE_LEAD} helpContext={helpContext} />}
          {view === 'weekday-variation' && <ExplainerBody layout="weekday-variation" lead={WEEKDAY_VARIATION_LEAD} helpContext={helpContext} />}
          {view === 'service-change' && helpContext?.diversionKey && LIVE_DIVERSIONS[helpContext.diversionKey] && serviceChangeAgency && <ExplainerBody layout="service-change" lead={serviceChangeLead(LIVE_DIVERSIONS[helpContext.diversionKey])} p2After={serviceChangeP2(LIVE_DIVERSIONS[helpContext.diversionKey], serviceChangeAgency)} p3After={serviceChangeP3After(LIVE_DIVERSIONS[helpContext.diversionKey])} helpContext={helpContext} />}
          {view === 'late-limit' && <ExplainerBody layout="late-limit" lead={LATE_LIMIT_LEAD} helpContext={helpContext} />}
          {view === 'route-rating' && helpContext?.filterNotice && <ExplainerBody layout="route-rating" lead={routeRatingLead(helpContext.filterNotice)} helpContext={helpContext} />}
          {view === 'new-schedule-data' && (
            <ExplainerBody layout="new-schedule-data" helpContext={helpContext}
              lead={helpContext?.agencyName ? newScheduleDataLead(helpContext.agencyName, shortDate(helpContext.lastRefreshedAt)) : ''} />
          )}
          {view === 'corrected-data' && (
            <ExplainerBody layout="corrected-data" helpContext={helpContext}
              lead={helpContext?.agencyName && helpContext.overrideNote ? helpContext.overrideNote : ''} />
          )}
          {view === 'beta-rollout' && (
            <ExplainerBody layout="beta-rollout" helpContext={helpContext} lead={helpContext?.agencyName ? betaRolloutLead(helpContext.agencyName) : ''} />
          )}
          {view === 'official-data' && (
            <ExplainerBody layout="official-data" helpContext={helpContext} lead={helpContext?.agencyName ? officialDataLead(helpContext.agencyName) : ''} />
          )}
          {view === 'route-data-quality' && <ExplainerBody layout="route-data-quality" lead={ROUTE_DATA_QUALITY_LEAD} helpContext={helpContext} />}
          {view === 'no-route-shape' && <ExplainerBody layout="no-route-shape" lead={NO_ROUTE_SHAPE_LEAD} helpContext={helpContext} />}

          {view === 'agency-detail' && (
            <div className="h-full overflow-y-auto px-5 py-4 space-y-4">
              {selectedAgency && (
                <>
                  <LinkCard as="button"
                    onClick={() => { onAgencySelect?.(selectedAgency.slug); onClose(); }} icon="chevron">{VIEW_ON_MAP}</LinkCard>

                  {selectedLiveRoutes.length > 0 && (
                    <div>
                      <div className="mb-2">
                        <Tag className="inline-block">{LIVE_TAG}</Tag>
                      </div>
                      <div className="space-y-1">
                        {selectedLiveRoutes.map(r => (
                          <ListRow
                            key={r.displayRouteShortName}
                            variant="spaced"
                            onClick={() => { onLiveRouteClick?.(r.slug, r.displayRouteShortName); onClose(); }}
                            className="justify-start gap-2"
                          >
                            <LiveIcon className="w-3 h-3 text-[var(--accent)] shrink-0" />
                            <span className="text-xs text-[var(--text-primary)]">{liveRouteLabel(r)}</span>
                          </ListRow>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedHistory && (
                    <div>
                      <div className="mb-2">
                        <Tag className="inline-block">{HISTORY_TAG}</Tag>
                      </div>
                      <p className="text-xs text-[var(--text-dim)]">
                        {historyCoversText(countOf(selectedHistory.routes.length, 'route'), historyYearsText)}
                      </p>
                    </div>
                  )}

                  {selectedLiveRoutes.length === 0 && !selectedHistory && (
                    <p className="text-xs text-[var(--text-dim)]">{AGENCY_NO_LIVE_OR_HISTORY}</p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
