import type { OpenInfoFn } from '../../components/InfoPanel';
import { StudioInfoProvider } from './studioInfo';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import StudioChips, { chipOptions } from './StudioChips';
import { ChipOptions } from '../../components/Interval/ChipMenu';
import type { SettingsSection } from '../../components/Interval/FilterPanel';
import { cutoffsSection, type SetCutoffs } from './StudioCutoffs';
import { useLocation, useNavigate } from 'react-router';
import { Bus, GitCompare } from 'lucide-react';
import { LiveIcon } from '../live/components/LiveIcon';
import type { Agency } from '../../App';
import ModeTab from '../../components/ModeTab';
import { ModeTabsProvider } from '../../components/ModeTabLabel';
import { AGENCY_COLUMN } from '../../../shared/noticeCopy';
import { agencyNames } from '../../../shared/agencyName';
import { useViewport } from '../../context/ViewportContext';
import { centreAgencySlugs, inAgencyArea } from '../../hooks/useAgencyData';
import { getSavedStudioAgency, saveStudioAgency, studioAgencyAtMap, studioAgencyToFollow } from '../../utils/studioAgency';
import { useSidebarFrame } from '../../context/SidebarFrame';
import { PAGE_NAMES, tabTitle } from '../../../shared/pageNames';
import { STUDIO_MANIFEST_DEV_URL, STUDIO_PAGES, parseStudioPath, studioAgencyFrom, studioAgencyListFrom, studioAddressFor, studioPageFor, studioPath, studioQueryAfterLegacy, type StudioLocation, type StudioPageKey } from '../../../shared/studioAgencies';
import { agencyFrameBounds } from '../../hooks/useAgencyData';
import { LIVE_AGENCY_BBOXES, LIVE_AGENCY_COUNT } from '../../../shared/livePollingConfig';
import { ELIGIBLE_SLUGS } from '../live/liveVehicles/constants';
import { LIVE_STUDIO_AGENCIES_URL, liveStudioMenu, liveStudioVehiclesOnly, type LiveStudioCoverage } from '../../../shared/liveStudioAgencies';
import { STUDIO_PAGE_NAMES } from '../../../shared/studioWording';
import Fleet from './Fleet';
import Live from './Live';
import { useLiveAgency } from '../live/LiveAgencyPage';
import StudioNoData from './StudioNoData';
import { type StudioMenu } from './StudioChips';
import { WidePanelHideProvider } from '../../components/ui/WidePanel';
import { STUDIO_NO_SEARCH, StudioSearchProvider, type StudioSearchState } from './StudioSearch';
import { AgencyDataSourceLink } from '../../components/Interval/cardUi';
import { AgenciesChip } from '../../components/Interval/FilterChips';
import { useDevFile } from './useDevFile';
import { ModeFoldSlot, MODE_EASE, useModeArriving, useModeLeaving } from '../../components/ModeTransition';
import { FEATURES } from '../../../shared/config';
import { StudioMapFrameProvider, studioFrameKey } from '../../context/StudioMapFrame';
import { MAP_URL, currentSearch, readUrlParam, urlParamUpdate } from '../../../shared/urlSchema';
import { linkWithoutView, peekFirstVisit, takeFirstVisit } from '../../components/Interval/map/mapView';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { NOW_PERIOD, type PeriodSetting } from '../../utils/nowPeriod';

/**
 * Atlas Studio (CIV-1828), a view of the main map as History is: App's top bar, its app tabs (Studio's pages in place of
 * the map's), the main map's chips, sidebar card, map, key and footer. The view owns the page, the agency and the route, in its
 * path (/studio/<page>/<agency>/<route>, CIV-1924); a page owns the rest. Each page lists only the agencies it has data for: Live's from
 * the Live map's own list (LIVE_AGENCY_SLUGS, CIV-2046), Fleet's from the built Studio files (STUDIO_MANIFEST_DEV_URL).
 * Local only (FEATURES.studio).
 */

const PAGE_ICONS: Record<StudioPageKey, typeof Bus> = { live: LiveIcon, fleet: Bus, schedules: GitCompare };

export interface StudioProps {
  /** Opens App's About panel (a card's Learn more). */
  onInfoOpen?: OpenInfoFn;
  agencyCatalog: Agency[];
  /** App's top-bar slot for the view's chips (headerPortalRef). */
  headerPortal: Element | null;
  /** App's view-tab row slot, where Studio's pages show as tabs. */
  tabsPortal: Element | null;
  /** Publishes Studio's own Settings sections (its agency, Live's cut-offs) to the shared top-bar gear (CIV-2006). */
  onSettingsSections?: (sections: readonly SettingsSection[]) => void;
  /** False while App is leaving Studio: the open page fades out, as the main map's modes do (CIV-1921). */
  active?: boolean;
  /** The top bar's search box, App's (CIV-2001). */
  searchBox?: StudioSearchState;
  /** The main map's loaded agency layers, for the stop card's nearby routes (as main Live's stop card reads them). */
  layers?: Record<string, GeoJSON.FeatureCollection>;
}

export default function Studio({ agencyCatalog, headerPortal, tabsPortal, onSettingsSections, active = true, searchBox, onInfoOpen, layers }: StudioProps) {
  // The address is the frame's (CIV-1924): /studio, /studio/<page>/<agency>/<route>. Pages never read or write it.
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const loc = parseStudioPath(pathname, search) ?? { page: null, agency: null, route: null };
  // A move inside Studio replaces the entry, as the main map's own address updates do (syncUrlParams), and keeps the
  // address's other parameters (the map's position).
  // #1763: the address as it is now, not the router's copy: the map writes its position with history.replaceState
  // (syncUrlParams), which the router never sees, so its `search` still holds where the map was when Studio opened and
  // a page switch put that old position back in the address.
  const go = (next: Partial<StudioLocation>) => {
    const n = { ...loc, ...next };
    navigate({ pathname: studioPath({ page: n.page, agency: n.page ? n.agency ?? slug : null, route: n.route }), search: window.location.search }, { replace: true });
  };
  // CIV-2046 (Ryan: "I think Live in Studio and Live in main app should have the same cities available"): the Live map's
  // own list; a city without recordings opens with the no-data note (CIV-1883).
  const fleetList = useDevFile<{ agencies: string[] }>(STUDIO_MANIFEST_DEV_URL);
  // The Live cities that have recorded figures (the recordings' own list), for the no-data note's "Live has:" rows (CIV-2054).
  const liveData = useDevFile<{ agencies: string[]; coverage?: LiveStudioCoverage }>(LIVE_STUDIO_AGENCIES_URL);
  // #1922: Live's menu and default offer only those cities once their list is in (9 were offered, 4 with figures); until then,
  // or where it can't be read, the Live map's own list stands in, the build's local-only cities too (Spokane: CIV-6048, it said
  // "No Live data" for Spokane while the slow dev list loaded).
  // CIV-3188 (b) (CIV-3173, Ryan picked 1: "Studio lists all 5 with live buses only"): the menu adds the cities the Live map
  // shows vehicles for that have no weekly figures yet; their page shows live vehicles only.
  const liveRead = liveData && liveData !== 'missing' && liveData.agencies.length ? liveData : null;
  const vehiclesOnly = useMemo(() => (liveRead ? liveStudioVehiclesOnly(liveRead.agencies, liveRead.coverage) : []), [liveRead]);
  const liveList = useMemo(() => ({ agencies: liveRead ? liveStudioMenu(liveRead.agencies, liveRead.coverage) : [...ELIGIBLE_SLUGS] }), [liveRead]);
  // One reading and one default for both pages (CIV-1898): the same list rule, the same default agency.
  const listOf = studioAgencyListFrom;
  // The address's page, or the first page that has the address's agency (studioPageFor); null until the lists load.
  // CIV-1883 (Ryan: "The city should be persistent"): the address's agency, else the one Studio was last on in this browser.
  // Opening a page with no agency in the address: the agency the map is on, when a Studio page has it, before the
  // remembered one (Ryan: "when I open Live in Studio and my screen is on Toronto does it force me over to Hamilton").
  const listedAnywhere = useMemo(() => new Set([...(listOf(liveList) ?? []), ...(listOf(fleetList) ?? [])]), [liveList, fleetList]); // eslint-disable-line react-hooks/exhaustive-deps
  // CIV-4420: a map on an agency no Studio page lists (Calgary) opens on that agency and its no-data note, never the remembered one.
  const inView = loc.agency ? null : studioAgencyAtMap(search, agencyCatalog, listedAnywhere);
  const wantedAgency = loc.agency ?? inView ?? getSavedStudioAgency();
  const page = studioPageFor(loc.page, wantedAgency, { live: listOf(liveList), fleet: listOf(fleetList), schedules: listOf(fleetList) });
  // The old query addresses (?page=live&agency=ttc&route=504, ?panel=closed) open their path (CIV-1924).
  // CIV-6324: /studio?agency=miway waits for the page Studio picks for MiWay (`page`, above), then opens it as its path.
  const legacy = studioAddressFor(pathname, search, page);
  useEffect(() => {
    if (!legacy) return;
    if (legacy.agency) saveStudioAgency(legacy.agency);
    const qs = studioQueryAfterLegacy(search);
    navigate({ pathname: studioPath(legacy), search: qs ? `?${qs}` : '' }, { replace: true });
  }, [search, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const pageAgencies = page ? listOf(page === 'live' ? liveList : fleetList) : null;
  // CIV-1883: a page without data for the chosen agency keeps the agency and says so (no silent swap to another one).
  // CIV-2054: on Live, a listed city with no recorded figures yet (the MBTA) gets the same note.
  const liveWithData = listOf(liveData);
  const lacksLiveData = page === 'live' && !!loc.page && !!wantedAgency && !!liveWithData && liveWithData.length > 0
    && !liveWithData.includes(wantedAgency) && !vehiclesOnly.includes(wantedAgency) && !!pageAgencies?.includes(wantedAgency);
  // CIV-4420: an empty list (the page's file missing) is no data for the agency either, never the default agency in its place.
  const noData = !!(page && wantedAgency && pageAgencies && !pageAgencies.includes(wantedAgency) && loc.page) || lacksLiveData;
  // The cities the note offers: the page's own, and on Live only those with figures.
  const withData = page === 'live' ? liveWithData : pageAgencies;
  const slug = noData ? wantedAgency! : studioAgencyFrom(wantedAgency, pageAgencies);
  const route = loc.route;
  // CIV-4911 (Ryan: "in studio opening live mode still lfuckng moves the viewpoint of the map omfg"): Studio's frame moves the
  // map only for something the user picked here (an agency, a route) or a first visit with no view of its own. Opening a page
  // (Live, Fleet, Schedules) never does, whatever agency it opens on (mapView.ts has no reason for it).
  const userPicked = useRef<boolean | null>(null);
  // CIV-5748: read without using it up while rendering (a render React throws away would lose it); taken once this one sticks.
  if (userPicked.current === null) userPicked.current = peekFirstVisit();
  useEffect(() => { takeFirstVisit(); }, []);
  // CIV-6324: a link to another agency than the one the map was last on is a new agency, so the map goes there (CIV-5737),
  // unless the link has a map position of its own. Only for the agency the visit opened on, until a page is opened here.
  const linkOpen = useRef(true);
  const pick = (next: Partial<StudioLocation>) => { userPicked.current = true; go(next); };
  const setRoute = (r: string | null) => pick({ route: r });
  const nameOf = (s: string) => { const a = agencyCatalog.find(x => x.slug === s); return a ? agencyNames(a).name : s; };
  // CIV-2054 (Ryan: names used consistently): the chip and the no-data note give each agency's full name (agencyNames().full).
  const fullNameOf = (s: string) => { const a = agencyCatalog.find(x => x.slug === s); return a ? agencyNames(a).full : s; };
  const cardNameOf = (s: string) => { const a = agencyCatalog.find(x => x.slug === s); return a ? agencyNames(a).card : { primary: s }; };
  const agency = nameOf(slug);
  // The agency's Live answer, read here and handed to the Live page (#1764). The Live tab's number is the agencies Live covers,
  // as on the main map (#1926), so only the Live page reads it (CIV-4612: Schedules asked the cloud reader for Kingston's,
  // which has no recording, and logged a 404 on every open).
  const liveState = useLiveAgency(active && slug && page === 'live' ? slug : '');
  const agencyOptions = useMemo(() => (pageAgencies ?? [slug]).filter(Boolean).map(s => [s, fullNameOf(s)] as const), [agencyCatalog, pageAgencies, slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const noDataRows = useMemo(() => (withData ?? []).map(s => ({ slug: s, ...cardNameOf(s) })), [agencyCatalog, withData]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new page or agency starts with no route open.
  const selected = useMemo(() => agencyCatalog.find(a => a.slug === slug) ?? null, [agencyCatalog, slug]);
  // The agency choice and its own source (the agency card's Source link, CIV-1890) sit in Studio's Settings menu (CIV-3179).
  // CIV-5718 (Ryan, 2026-12-14: "in Live maybe we should move the agencies back into a filter thing like in normal map except
  // you can only select one?"): on Live the choice is the main map's own Agencies chip in the top bar, one agency at a time.
  const liveAgencies = useMemo(() => agencyCatalog.filter(a => (pageAgencies ?? []).includes(a.slug)), [agencyCatalog, pageAgencies]);
  const onPickAgency = (s: string) => pick({ agency: s, route: null });
  const agencyMenu: StudioMenu | null = page && slug ? {
    key: 'agency', label: AGENCY_COLUMN, value: slug, options: agencyOptions, onPick: onPickAgency,
    after: selected ? <AgencyDataSourceLink agency={{ slug: selected.slug, websiteUrl: selected.websiteUrl ?? undefined }} /> : null,
    ...(page === 'live' ? {
      chip: (open: boolean, toggle: () => void, close: () => void) => (
        <AgenciesChip single agencies={liveAgencies} selectedAgencies={new Set([slug])} bounds={null} open={open} onToggle={toggle}
          setSelectedAgencies={next => { const picked = [...(typeof next === 'function' ? next(new Set([slug])) : next)][0]; if (picked && picked !== slug) onPickAgency(picked); close(); }} />
      ),
    } : { inSettings: true }),
  } : null;
  // The active page's tab toggles its panel off, like the main map's mode tabs (#1588): Studio stays open on its own map with the
  // agency still chosen and no panel (?panel=closed); any tab opens its page again.
  // Opening Studio with no page in the address is the same state: its map, the remembered agency, no panel (Ryan: Live and Fleet open only when clicked).
  const closed = !loc.page;
  // The map's framing is the frame's (CIV-1925, CIV-1921): one key per agency and route, and the key last framed, kept across pages.
  const framedMemory = useRef<string | null>(null);
  // Closing the panel or leaving Studio fades the page out the way it came in (useModeLeaving, as the main map's modes leave,
  // CIV-1921): for that ease the page keeps showing what it showed, with no chips, while the address has already moved on.
  const open = active && !closed;
  // CIV-4422: Studio's Time choice (Fleet, Live) is the frame's, in the link as p (CIV-1925: pages never touch the address):
  // it opens on the link's p, Now when there is none, and while a page shows Time the frame writes p=now or the period picked.
  const [time, setTime] = useState<PeriodSetting | string>(() => readUrlParam(currentSearch(), MAP_URL.period) ?? NOW_PERIOD);
  const [timeShown, setTimeShown] = useState(false);
  const showTime = useCallback(() => { setTimeShown(true); return () => setTimeShown(false); }, []);
  useEffect(() => { if (timeShown) syncUrlParams(urlParamUpdate(MAP_URL.period, time as PeriodSetting)); }, [timeShown, time]);
  const leaving = useModeLeaving(open, true);
  // CIV-5733: opening a page waits for the map's chips to fold away first (useModeArriving); its own chips then fold in.
  const arriving = useModeArriving(open, true);
  // Live's planner cut-offs (CIV-1886) are the frame's now, kept across routes, so the shared gear can show their
  // Settings section without the Live page drawing a gear of its own.
  const [cutoffs, setCutoffs] = useState<SetCutoffs>({});
  const liveReady = liveState.kind === 'done' && liveState.data.status === 'ready';
  const settingsSections: SettingsSection[] = [];
  // CIV-3179: the agency choice lives in Settings on Fleet and Schedules (on Live it is the Agencies chip in the bar).
  if (open && agencyMenu && agencyMenu.inSettings) {
    settingsSections.push({ title: agencyMenu.label, content: <div className="flex flex-col gap-1"><ChipOptions value={agencyMenu.value} onPick={agencyMenu.onPick} options={chipOptions(agencyMenu)} />{agencyMenu.after && <div className="pt-2">{agencyMenu.after}</div>}</div> });
  }
  if (open && page === 'live' && route && liveReady) settingsSections.push(cutoffsSection(cutoffs, setCutoffs));
  useEffect(() => { onSettingsSections?.(settingsSections); }, [open, page, slug, route, liveReady, cutoffs, selected, agencyOptions, onSettingsSections]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onSettingsSections?.([]), [onSettingsSections]);
  // CIV-2054, #1618: where the no-data note moves the map: the agency's routes' extent (agencyFrameBounds), else its Live area.
  const noDataFrame = useMemo((): [number, number][] | null => {
    const b = agencyFrameBounds(agencyCatalog, slug, LIVE_AGENCY_BBOXES[slug]);
    return b ? [[b[0], b[1]], [b[2], b[3]]] : null;
  }, [slug, agencyCatalog]);
  const now = { page, slug, route, noData, agency, fullAgency: fullNameOf(slug), noDataRows, noDataFrame };
  const held = useRef(now);
  if (open) held.current = now;
  const v = open ? now : held.current;
  const frameKey = studioFrameKey(v.slug);
  // A key the user didn't pick for (a page opening on the map's or the remembered agency) counts as framed: the map stays put.
  // A link's own agency doesn't, when the map was last left outside it.
  const link = linkWithoutView();
  const linkedElsewhere = linkOpen.current && link != null && parseStudioPath(link.pathname, link.search)?.agency === v.slug && !agencyCatalog.some(a => a.slug === v.slug && inAgencyArea(a, link.lastView));
  if (!userPicked.current && !linkedElsewhere && framedMemory.current !== frameKey) framedMemory.current = frameKey;
  const mapFrame = useMemo(() => ({ frameKey, framedMemory }), [frameKey]);
  const pickPage = (k: StudioPageKey) => {
    userPicked.current = false;
    linkOpen.current = false;
    // Closing keeps the agency: /studio opens on the one Studio was last on (CIV-1883).
    // CIV-4420: only an agency the page lists is remembered, as below; a no-data agency (Calgary) is not.
    if (k === page && !closed) { if (pageAgencies?.includes(slug)) saveStudioAgency(slug); go({ page: null, route: null }); return; }
    // A page switch carries the open route across (Ryan, CIV-1925: Live on the 504 opens Fleet on the 504) and keeps the map
    // where it is, as the main map's mode tabs do: the new page's view counts as framed when the map already shows this
    // agency. A new agency (or a first open) still frames.
    const keep = closed ? null : route;
    // #1763 (Ryan: "The map should keep the same position and zoom across Studio's screens unless the user moves it"):
    // opening a page from Studio's main menu while the map is already on this agency counts as framed too, so the map stays.
    // CIV-4420 (#2268): opened from Studio's menu over an agency no page lists (Calgary), the page opens on that agency and its
    // no-data note; slug there is the list's fallback (YRT), which moved the map to Newmarket.
    // CIV-5797: the map's centre as it is now (the map writes its position past the router), so reopening over Buffalo opens
    // the NFTA, not the TTC Studio closed on.
    const atMapNow = closed ? studioAgencyAtMap(window.location.search, agencyCatalog, listedAnywhere) : null;
    const target = closed && atMapNow ? atMapNow : slug;
    const onAgency = closed && studioAgencyAtMap(window.location.search, agencyCatalog, listedAnywhere) === target;
    if (onAgency || framedMemory.current?.startsWith(`${target}:`)) framedMemory.current = studioFrameKey(target);
    go({ page: k, agency: target, route: keep });
  };
  // CIV-5797 (Ryan opened Live over Buffalo, "No Live data for the NFTA yet", panned to Toronto and the NFTA note stayed): an
  // open page follows the agency at the map's centre once the centre leaves its agency's area, without moving the map
  // (counted as framed, CIV-4911). Over no agency's area (a lake) it keeps the one it has.
  // A pick from the agency menu holds until the map's centre moves to another agency's area (CIV-5718's Agencies button):
  // the centre the agency was shown at is kept, and only a different centre moves the page on.
  // CIV-6324 (#2417): read here from the map's real view (centreAgencySlugs, as the map's Now clock reads it), and null until there is one:
  // before that it stands for a default view over Toronto, and its first real value counted as the map having moved, so a
  // link to any agency but the one the map was last on was rewritten to that one.
  const { bounds } = useViewport();
  const centreKey = useMemo(() => (bounds && agencyCatalog.length ? centreAgencySlugs(agencyCatalog, bounds).sort().join('|') : null), [agencyCatalog, bounds]);
  const shownAt = useRef<{ slug: string; centre: string } | null>(null);
  useEffect(() => {
    if (!open || !page || !slug || centreKey == null) return;
    if (shownAt.current?.slug !== slug) shownAt.current = { slug, centre: centreKey };
    const next = studioAgencyToFollow(slug, centreKey ? centreKey.split('|') : [], centreKey !== shownAt.current.centre, studioAgencyAtMap(window.location.search, agencyCatalog, listedAnywhere));
    if (!next) return;
    framedMemory.current = studioFrameKey(next);
    userPicked.current = false;
    linkOpen.current = false;
    go({ agency: next, route: null });
  }, [open, page, slug, centreKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Remember the agency when it is the one asked for, never a fallback another page's list swapped in.
  useEffect(() => { if (active && page && slug && slug === wantedAgency && pageAgencies?.includes(slug)) saveStudioAgency(slug); }, [active, page, slug, wantedAgency, pageAgencies]);
  useEffect(() => { if (active) document.title = tabTitle(PAGE_NAMES.studio, agency); }, [active, agency]);
  const frameStyle = useSidebarFrame().style;

  return (
    <StudioInfoProvider value={onInfoOpen}>
    <StudioSearchProvider value={searchBox ?? STUDIO_NO_SEARCH}>
    <StudioMapFrameProvider value={mapFrame}>
    <WidePanelHideProvider canHide={open && !v.route && !v.noData}>
      {/* CIV-3187 (Ryan picked 1: "should the apps/modes do the same thing where they de-expand when you enter into one of
          them?"): with a page open, the other Studio tabs fold to their icon by the main map's own tab rule. */}
      {active && tabsPortal && page && createPortal(
        <ModeTabsProvider nonMapViewActive={FEATURES.collapseModeTabs && !closed}>{STUDIO_PAGES.map(k => {
          const Icon = PAGE_ICONS[k];
          return (
            <Fragment key={k}>
              <ModeTab icon={<Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />} label={STUDIO_PAGE_NAMES[k]} extra={k === 'live' ? LIVE_AGENCY_COUNT : undefined} active={!closed && page === k} onClick={() => pickPage(k)} />
            </Fragment>
          );
        })}</ModeTabsProvider>,
        tabsPortal,
      )}
      {/* #1747 (Ryan: "Inside Studio why is the settings button hidden on the main page but it appears when you open Schedules
          app?"): with no page open the top bar still holds the Settings gear, alone; a page's chips bring it with their menus. */}
      {/* CIV-5733: each holds its chips in a fold slot (ModeFoldSlot), so opening and closing a page folds them in and out while
          the map's own chips fold away under it (FilterChips' 'page' row), as CIV-1567's mode changes do. */}
      {active && closed && !leaving && <ModeFoldSlot container={headerPortal}>{slot => <StudioChips container={slot} menus={[]} />}</ModeFoldSlot>}
      {((open && !arriving) || leaving) && (
        <ModeFoldSlot container={open ? headerPortal : null}>{chips => (
        <div className={open ? '' : `opacity-0 transition-opacity ${MODE_EASE} pointer-events-none`}>
          {v.noData && (
            <StudioNoData pageName={v.page ? STUDIO_PAGE_NAMES[v.page] : STUDIO_PAGE_NAMES.live} agencyName={v.fullAgency} rows={v.noDataRows} frameTo={v.noDataFrame} liveCities={v.page === 'live' || !v.page ? agencyCatalog : undefined} onPick={s => pick({ agency: s, route: null })} agencyMenu={agencyMenu} headerPortal={chips} frameStyle={frameStyle} />
          )}
          {!v.noData && v.page === 'fleet' && v.slug && (
            <Fleet key={v.slug} slug={v.slug} agency={v.agency} route={v.route} setRoute={setRoute} onOpenSchedulesRoute={r => pick({ page: 'schedules', route: r })} agencyMenu={agencyMenu} headerPortal={chips} frameStyle={frameStyle} time={time} setTime={setTime} showTime={showTime} />
          )}
          {!v.noData && v.page === 'schedules' && v.slug && (
            <Fleet key={v.slug} view="schedules" slug={v.slug} agency={v.agency} route={v.route} setRoute={setRoute} agencyMenu={agencyMenu} headerPortal={chips} frameStyle={frameStyle} time={time} setTime={setTime} showTime={showTime} />
          )}
          {!v.noData && v.page === 'live' && v.slug && (
            <Live key={v.slug} slug={v.slug} vehiclesOnly={vehiclesOnly.includes(v.slug)} frameTo={v.noDataFrame} route={v.route} setRoute={setRoute} state={liveState} agencyMenu={agencyMenu} headerPortal={chips} frameStyle={frameStyle} time={time} setTime={setTime} showTime={showTime} cutoffs={cutoffs} setCutoffs={setCutoffs} mapLayers={layers} />
          )}
        </div>
        )}</ModeFoldSlot>
      )}
    </WidePanelHideProvider>
    </StudioMapFrameProvider>
    </StudioSearchProvider>
    </StudioInfoProvider>
  );
}
