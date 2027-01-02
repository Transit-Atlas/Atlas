import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { BACK_TO_MAP_LABEL, LIVE_TAB_LABEL, MEASURE_LABEL } from '../../../shared/noticeCopy';
import { ViewLoadingPill } from '../../components/ViewLoadingPanel';
import { RouteTitleName } from '../../components/RouteRowName';
import { PanelBody } from '../../components/ui/Panel';
import { StudioLiveSearch } from './StudioSearch';
import { StudioRouteList } from './StudioRouteList';
import { routeNumberOf } from './routeNumberOf';
import { useLinkedStop, useStudioStopLink } from './useStudioStopLink';
import { linkHadView } from '../../components/Interval/map/mapView';
import { NOT_MEASURED_LINE_COLOUR } from '../../components/Interval/map/routeStyle';
import StudioPanel from '../../components/ui/WidePanel';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { MapNote } from '../../components/ui/MapNote';
import { STUDIO_MAP_MEASURES, type MapMeasure } from '../live/components/routeMapModel';
import { liveFrequencySegments, networkFrequencySegments, openRouteDirectionGap, type LiveRowLine } from '../../utils/liveFrequencyColours';
import { useLiveGapsNow } from '../../hooks/useLiveGapsNow';
import { MAP_KEY_FREQUENCY } from '../../../shared/noticeCopy/mapKeys';
import { useColorMode } from '../../hooks/useColorMode';
import { periodChoices, timeChipContent, timeChipLabel, timeChipValue } from '../../components/Interval/pickers';
import { useStudioTimeSetting, type StudioTime } from './useStudioTime';
import { LIVE_BAND_KEYS, livePeriodChoices, useLiveBand, type LiveBandSetting } from '../live/components/liveBandNow';
import { NOW_PERIOD } from '../../utils/nowPeriod';
import WidgetPanel from '../live/components/tool/WidgetPanel';
import { studioScope, useLiveBody } from '../live/components/tool/useLiveBody';
import { StudioStopCard } from './StudioStopCard';
import { SidebarCardHeader, SidebarCardHeaderBlock, SidebarCardShell } from '../../components/Interval/cardUi';
import { AgencyCard } from '../../components/Interval/AgencyCard';
import { NO_LIST_FILTERS } from '../../components/Interval/agencyCard/agencyRoutes';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { liveAgencyDayHour } from '../../../shared/liveScheduledHeadway';
import { usePageMapOverlay, type MapPick } from '../../context/PageMapOverlay';
import { useViewport } from '../../context/ViewportContext';
import { useStudioMapFrame } from '../../context/StudioMapFrame';
import { useAgencies } from '../../hooks/useAgencies';
import { useLiveAgencyName } from '../../hooks/useLiveAgencyName';
import type { LiveAgencyState } from '../live/LiveAgencyPage';
import { DataUpTo } from '../live/routeReport';
import { routeLabels } from '../../../shared/format';
import type { DashboardBand } from '../../../shared/liveDashboard';
import { DIRECTION_LABEL } from '../../../shared/liveWording';
import { routeListGaps as buildRouteListGaps } from '../../../shared/liveGapsNow';
import { buildRouteKey } from '../../../shared/routeKey';
import { GAP_MEASURES } from '../../../shared/liveDashboard';
import { useStudioInfo } from './studioInfo';
import LiveGlance from './LiveGlance';
import RouteRightNow from './RouteRightNow';
import StudioRunningRoutes, { StudioLiveDot, useStudioRunning } from './StudioRunningRoutes';
import LiveVehiclesOnly from './LiveVehiclesOnly';
import StudioLivePanel from './StudioLivePanel';
import { useStudioLiveVehicles, type StudioLiveVehicles } from './useStudioLiveVehicles';
import { PanelSectionsProvider } from '../live/components/panelSections';
import type { PanelWidget } from '../live/components/tool/WidgetPanel';
import StudioChips, { type StudioMenu } from './StudioChips';
import { ChipMenu, ChipOptions, useChipRow } from '../../components/Interval/ChipMenu';
import PillCount from '../../components/ui/PillCount';
import { CutoffFigures, type SetCutoffs } from './StudioCutoffs';
import StudioNotSeenByHour from './StudioNotSeenByHour';
import { findLiveRouteRow, liveRouteNumber } from '../../../shared/liveAgency';
import { onMapRoutes, useMapRoutesFor } from '../../context/MapRoutes';

/**
 * Live, the first page of Atlas Studio on the main map (CIV-1828 step 2): where vehicles lose time, stop to stop, from the
 * recordings. The Live tool's own logic (useLiveBody, one source for both) on the main map's frame: Studio's chips in the
 * top bar, the sidebar as the main map's card (Panel sidebar), the map drawn through the page overlay, the key in the
 * map's key slot and its note in the notice slot. The shell owns the agency and the route; this owns the measure, the
 * time of day, the direction and the picked stop or stretch.
 */

export interface LiveProps extends StudioTime {
  slug: string;
  route: string | null;
  setRoute: (r: string | null) => void;
  /** The agency's Live answer (useLiveAgency), read by the shell so the Live tab's count shows on every page (#1764). */
  state: LiveAgencyState;
  /** The agency menu, the shell's, first in the top bar. */
  agencyMenu: StudioMenu | null;
  headerPortal: Element | null;
  /** The sidebar card's place, from the Studio frame (useSidebarFrame), as History's panels. */
  frameStyle: CSSProperties;
  /** CIV-3188 (b): vehicles on the Live map, no weekly figures yet: the page shows live vehicles only (LiveVehiclesOnly). */
  vehiclesOnly?: boolean;
  /** The city's corners, where a vehicles-only page moves the map. */
  frameTo?: readonly [number, number][] | null;
  /** The planner's cut-offs and their setter, kept by the Studio frame (the shared gear shows their section). */
  cutoffs?: SetCutoffs;
  setCutoffs?: (next: SetCutoffs) => void;
  /** The main map's loaded agency layers: the stop card's nearby routes read every agency near the stop, as main Live's does. */
  mapLayers?: Record<string, GeoJSON.FeatureCollection>;
}

export default function Live({ vehiclesOnly, frameTo, cutoffs, setCutoffs, ...props }: LiveProps) {
  // CIV-5723: every Live page draws the agency's current vehicles, the figures page too.
  const summary = props.state.kind === 'done' && props.state.data.status === 'ready' ? props.state.data.summary : null;
  const rows = useMemo(() => (summary ? [...summary.routes, ...summary.held] : []), [summary]);
  const live = useStudioLiveVehicles(props.slug, props.route, props.setRoute, rows);
  if (vehiclesOnly) return <LiveVehiclesOnly {...props} frameTo={frameTo} live={live} />;
  return <LiveWithFigures {...props} live={live} cutoffs={cutoffs ?? {}} setCutoffs={setCutoffs ?? (() => {})} />;
}

function LiveWithFigures({ mapLayers, live, slug, route, setRoute, state, agencyMenu, headerPortal, frameStyle, time, setTime, showTime, cutoffs, setCutoffs }: Omit<LiveProps, 'vehiclesOnly' | 'frameTo'> & { live: StudioLiveVehicles; cutoffs: SetCutoffs; setCutoffs: (next: SetCutoffs) => void }) {
  const agencyName = useLiveAgencyName(slug);
  const { agencies } = useAgencies();
  // CIV-4422: Time opens on Now, which follows the clock (CIV-5478: the real period, Late and Overnight too, liveBandNow); picking a band holds it.
  const [bandSetting, setBand] = useStudioTimeSetting<DashboardBand>({ time, setTime, showTime }, LIVE_BAND_KEYS);
  const band = useLiveBand(bandSetting, agencies.find(a => a.slug === slug)?.timezone);
  if (state.kind !== 'done' || state.data.status !== 'ready') {
    return (
      <>
        <StudioChips container={headerPortal} menus={[agencyMenu]} />
        {/* CIV-4705 (Ryan: "IN STUDIO THE FUCKING LOADING PILL IS STILL NOT IN THE RIGHT PLACR"): loading shows only in the map's
            own loading pill (CIV-3216, CIV-4419), never a card; one way of saying why there's nothing (CIV-1925 phase 4). */}
        {state.kind === 'loading' ? <ViewLoadingPill what={agencyName} />
          : <StudioPanel style={frameStyle}><PanelEmpty kind={state.kind === 'error' ? 'error' : 'empty'}>{state.kind === 'error' ? state.reason : state.data.status !== 'ready' ? state.data.reason : null}</PanelEmpty></StudioPanel>}
      </>
    );
  }
  return <Ready live={live} slug={slug} agencyName={agencyName} s={state.data.summary} route={route} setRoute={setRoute} band={band} bandSetting={bandSetting} setBand={setBand} agencyMenu={agencyMenu} headerPortal={headerPortal} frameStyle={frameStyle} cutoffs={cutoffs} setCutoffs={setCutoffs} mapLayers={mapLayers} />;
}

/** CIV-5476: Studio's Frequency view (Studio only; not a Live measure, so the map's measures and steps don't change). */
const FREQUENCY_VIEW = 'frequency';
type StudioView = MapMeasure | typeof FREQUENCY_VIEW;
type ViewOptions = ReadonlyArray<readonly [StudioView, string]>;

function Ready({ mapLayers, live, slug, agencyName, s, route, setRoute, band, bandSetting, setBand, agencyMenu, headerPortal, frameStyle, cutoffs, setCutoffs }: Omit<LiveProps, 'route' | 'state' | 'vehiclesOnly' | 'frameTo' | 'time' | 'setTime' | 'showTime'> & { cutoffs: SetCutoffs; setCutoffs: (next: SetCutoffs) => void;
  live: StudioLiveVehicles; agencyName: string; s: Parameters<typeof useLiveBody>[0]['s']; route: string | null; band: DashboardBand; bandSetting: LiveBandSetting; setBand: (b: LiveBandSetting) => void;
}) {
  // CIV-5476 (Ryan picked 1): a Frequency view, the lines coloured by the real gaps between vehicles on the main map's tiers,
  // shown first and by default at Now, for an open route (its card rows) and the network (phase 2: each route's gaps now
  // from the cloud reader); past periods keep no view, as before. Undefined until the planner picks; their pick then stands.
  const [picked, setPicked] = useState<StudioView | null | undefined>(undefined);
  const frequencyHere = bandSetting === NOW_PERIOD;
  const view = picked === undefined ? (frequencyHere ? FREQUENCY_VIEW : null) : picked;
  const frequencyOn = view === FREQUENCY_VIEW && frequencyHere;
  const measure: MapMeasure | null = view === FREQUENCY_VIEW ? null : view;
  // Each direction's card rows with their live gaps and shapes, handed up by the route card's own reading.
  // Kept with the route they are for, so another route's rows never colour this one (no reset effect: a child's rows
  // arrive before a parent's effect would run, and were wiped).
  const [rowLines, setRowLines] = useState<{ route: string | null; byDir: ReadonlyMap<number, readonly LiveRowLine[]> }>({ route: null, byDir: new Map() });
  const onRowLines = useCallback((d: number, rows: readonly LiveRowLine[]) => setRowLines(prev => ({ route, byDir: new Map(prev.route === route ? prev.byDir : []).set(d, rows) })), [route]);
  const colorMode = useColorMode();
  const [dir, setDir] = useState<number | null>(null);
  const linkedStop = useLinkedStop(slug);
  const [pick, setPick] = useState<MapPick | null>(linkedStop ? { kind: 'stop', stopId: linkedStop } : null);
  // CIV-6392: the routes under a click where lines meet, listed in the panel's place, with this page's own stretch there.
  const [meeting, setMeeting] = useState<{ keys: string[]; stretch: MapPick | null } | null>(null);
  const { buses, cardRef, closeLists } = live;
  const { bounds } = useViewport();
  const pickRoute = (r: string | null) => { setRoute(r); if (!r) setDir(null); setPick(null); };
  const onInfoOpen = useStudioInfo();
  const listed = useStudioRunning(slug, live.vehicles);
  const { agencies } = useAgencies();
  const agencyEntry = agencies.find(a => a.slug === slug) ?? null;
  const geo = useAgencyGeo(slug);
  const layers = useMemo(() => (geo ? { [slug]: geo } : {}), [geo, slug]);
  const m = useLiveBody({ agency: slug, agencyName, s, route, setRoute: pickRoute, dir, setDir, band, measure, pick, setPick, inStudio: true });
  const shownRows = rowLines.route === route ? rowLines.byDir.get(m.shown) : undefined;
  // CIV-6089: read on the agency panel too (not only for the Frequency view), so its route list shows each route's
  // live spacing from this same answer. With a route open the list is gone and its own line reads its card rows, but the
  // Frequency view still colours the other routes' lines behind it.
  const networkGaps = useLiveGapsNow(slug, true);
  // CIV-6107 (Ryan: real gaps in both pages): the lines under this page's own take the same colours main Live gives them, so a
  // route this page has no recorded line for now (every one of them overnight) still shows its live gap.
  const { setLineGaps } = live;
  // The open route's line shows one direction, so only that direction's gap colours what is under it.
  const openKey = useMemo(() => route ? findLiveRouteRow([...s.routes, ...s.held], route)?.route ?? route : null, [route, s.routes, s.held]);
  // CIV-6439 (CIV-6048 parity): with a route open, the other routes' faint lines take their live gap colours in every view, as
  // on main Live; in a measure view they were left grey.
  const lineGaps = useMemo(() => {
    if (!frequencyOn && !route) return null;
    const all = networkGaps ?? { agency: slug, now: 0, routes: {} };
    if (!openKey || !all.routes[openKey]) return all;
    // Outside Frequency the open route reads its own measure, so its line under the page's takes no gap colour.
    if (!frequencyOn) { const { [openKey]: _open, ...others } = all.routes; return { ...all, routes: others }; }
    return { ...all, routes: { ...all.routes, [openKey]: all.routes[openKey].filter(d => d.directionId === m.shown) } };
  }, [frequencyOn, networkGaps, slug, route, openKey, m.shown]);
  useEffect(() => { setLineGaps(lineGaps); return () => setLineGaps(null); }, [setLineGaps, lineGaps]);
  // CIV-6471: a held route listed as running takes its gap dot too, as on main Live, whose list leaves no route out.
  const routeListGaps = useMemo(() => buildRouteListGaps([...s.routes, ...s.held].map(row => ({ agency: slug, shortName: liveRouteNumber(row), keys: [row.route] })), () => networkGaps, buildRouteKey), [networkGaps, s.routes, s.held, slug]);
  // CIV-5794 (Ryan: "why without live on do i see less routes with the same filters than with live on"): the network map
  // draws only the routes the map's filters keep (Frequency, Day, Time; MapRoutes); an open route draws whole, and the
  // card's network figures stay whole-network.
  const mapRoutes = useMapRoutesFor(slug);
  // CIV-6094: a mode pill filters the map's vehicles and lines as well as the list: the picked mode's routes, from the agency card.
  const [modeRoutes, setModeRoutes] = useState<ReadonlySet<string> | null>(null);
  const { setModeRoutes: setVehicleModeRoutes } = live;
  const onModeRoutes = useCallback((only: ReadonlySet<string> | null) => { setModeRoutes(only); setVehicleModeRoutes(only); }, [setVehicleModeRoutes]);
  const mapModel = useMemo(() => {
    // A segment's route is Live's key (Viva Blue's "blue"); the map's filter names routes by their short name.
    const shortNameOf = (key: string | undefined) => { const row = key ? findLiveRouteRow([...s.routes, ...s.held], key) : null; return row ? liveRouteNumber(row) : key; };
    const kept = route ? m.model : { ...m.model, segments: onMapRoutes(onMapRoutes(m.model.segments, mapRoutes, seg => shortNameOf(seg.route)), modeRoutes, seg => shortNameOf(seg.route)) };
    if (!frequencyOn) return kept;
    // The open route's stretches no card row covers take its shown direction's whole-line gap, else its slower direction's,
    // the one main Live colours the open route's line by (CIV-6048: Spokane's 4 was grey here and yellow on Live).
    const directionGap = openKey ? openRouteDirectionGap(lineGaps?.routes[openKey], networkGaps?.routes[openKey]) : null;
    // CIV-5990 (Ryan: "the rest of the routes do not fade when i click one"): an open route with no live reading draws in
    // Live's not-measured grey at full strength, as main Live draws its picked route, so it stands out over the faded others.
    if (route) return { ...kept, segments: liveFrequencySegments(kept.segments, shownRows, colorMode, directionGap).map(seg => (seg.color ? seg : { ...seg, color: NOT_MEASURED_LINE_COLOUR })) };
    return { ...kept, segments: networkFrequencySegments(kept.segments, networkGaps, colorMode) };
  }, [frequencyOn, m.model, route, shownRows, networkGaps, lineGaps, openKey, colorMode, mapRoutes, modeRoutes, s.routes, s.held]);

  // The page overlay: the map draws Live's segments, the pick's card follows its anchor. The overlay's pick callback is kept
  // in a ref: a new one each render would redraw the map every time.
  const onMapPick = useRef(m.onMapPick);
  onMapPick.current = m.onMapPick;
  const { setOverlay } = usePageMapOverlay();
  // "Data up to" sits in the map's loading-pill spot (the counts row), shown once loading finishes.
  const shownMeasure: StudioView | null = frequencyOn ? FREQUENCY_VIEW : m.held && measure && !GAP_MEASURES.has(measure) ? null : measure;
  // CIV-2000: a held route has only the measures read from gaps between vehicles.
  const measureOptions = useMemo((): ViewOptions => [
    ...(frequencyHere ? [[FREQUENCY_VIEW, MAP_KEY_FREQUENCY] as const] : []),
    ...(m.held ? STUDIO_MAP_MEASURES.filter(([k]) => GAP_MEASURES.has(k)) : STUDIO_MAP_MEASURES),
  ], [m.held, frequencyHere]);
  // The bottom pills: "Data up to…", then Views (CIV-3171, Ryan, 2026-11-28, picked 1: the late key moved from a pill here to
  // Measurements' Late row, which Learn more opens) by the locate-me button (CIV-3160, Ryan, 2026-11-28: "1", "Bottom, by locate me"): it only changes what
  // the map's lines are coloured to show, so it sits with the map's own controls, out of the top bar.
  const statusPill = useMemo(() => (
    <>
      <DataUpTo pill dates={m.dataDates} route={m.dataRoute} />
      <ViewsPill value={shownMeasure ?? ''} options={measureOptions} onPick={k => setPicked(k === shownMeasure ? null : k as StudioView)} />
    </>
  ), [m.dataDates, m.dataRoute, shownMeasure, measureOptions]);
  const onPick = useMemo(() => (p: MapPick | null) => { setMeeting(null); onMapPick.current(p); }, []);
  // CIV-6285: a picked stop opens the main map's stop card in the panel, so the map shows no small card of its own for it.
  const stopPick = pick?.kind === 'stop' ? pick.stopId : null;
  // CIV-6048: a stop picked on the map frames the map on it as main Live's stop pick does; a stop opened from a vehicle's card
  // keeps its own rule (openVehicleStop: only off screen). `flownStop` holds the stop already handled either way.
  // A link with a map position of its own keeps it (linkHadView).
  const flownStop = useRef<string | null>(linkHadView() ? linkedStop : null);
  useStudioStopLink(slug, stopPick);
  // A link's stop that this agency no longer has opens nothing, as on the main map.
  const stopGone = linkedStop != null && stopPick === linkedStop && !!geo && !geo.features.some(f => f.geometry?.type === 'Point' && String(f.properties?.stopId) === linkedStop);
  useEffect(() => { if (stopGone) setPick(null); }, [stopGone]);
  // The list of meeting routes gives way to whatever opens next: a route, a vehicle, or a list of vehicles.
  const opened = `${route ?? ''}|${buses.card?.id ?? ''}|${buses.pickVehicles.length > 1}`;
  useEffect(() => { setMeeting(null); }, [opened]);
  useEffect(() => {
    if (!stopPick) { flownStop.current = null; return; }
    if (flownStop.current === stopPick) return;
    const stop = m.model.stops.find(s => s.stopId === stopPick);
    const geoStop = geo?.features.find(f => f.geometry.type === 'Point' && f.properties?.stopId === stopPick);
    const lonLat = stop?.lonLat ?? (geoStop && geoStop.geometry.type === 'Point' ? (geoStop.geometry.coordinates as [number, number]) : null);
    // Not on screen yet while the agency's stops load (a link's stop): moved to once they are in.
    if (lonLat) { flownStop.current = stopPick; live.buses.flyToStop?.(lonLat); }
  }, [stopPick, m.model.stops, geo, live.buses]);
  // Studio's frame owns where the map is framed (CIV-1925); Live only says when what it draws is still loading.
  const { frameKey, framedMemory, holdFrame } = useStudioMapFrame(m.frameKey !== (route ? `route-${route}` : 'network-all'));
  // CIV-6108: the opened route's drawn lines (the shown direction and its stops), for the shared on-screen check.
  const openRouteLines = useMemo(() => route ? { key: `${slug}:${route}`, lines: [...m.model.segments.map(s => s.coordinates), ...m.model.stops.map(s => [s.lonLat] as const)] } : null, [slug, route, m.model]);
  const vehicleCardOpen = buses.card != null;
  const routeClicks = useMemo(() => ({ agencySlug: slug, onRoutes: (keys: string[], stretch: MapPick | null) => onRoutes.current(keys, stretch) }), [slug]);
  const meetingOpen = useRef(false);
  meetingOpen.current = meeting != null;
  const closeOpen = useCallback(() => { const lists = closeLists(); return meetingOpen.current || lists; }, [closeLists]);
  // CIV-6300: what the map's key explains. With no view picked each line takes its main-map frequency colour (CIV-2191); a measure has colours of its own.
  const lineColours = frequencyOn ? 'frequencyNow' : measure ? null : 'frequency';
  useEffect(() => {
    setOverlay({ layer: { kind: 'segments', model: mapModel, measure: measure ?? 'late', heat: m.heat }, lineColours, selected: pick, onPick, routeClicks, closeOpen, anchor: m.anchor, card: stopPick ? null : m.card, frameKey, framedMemory, holdFrame, frameCard: cardRef, statusPill, openRouteLines, vehicleCardOpen });
  }, [setOverlay, mapModel, measure, lineColours, m.heat, pick, onPick, routeClicks, closeOpen, m.anchor, m.card, stopPick, frameKey, framedMemory, holdFrame, cardRef, statusPill, openRouteLines, vehicleCardOpen]);
  useEffect(() => () => setOverlay(null), [setOverlay]);

  const directionMenu: StudioMenu | null = route && m.v3 && m.ids.length > 1
    ? { key: 'direction', label: DIRECTION_LABEL, value: String(m.shown), options: m.ids.map(id => [String(id), m.v3!.directionLabels[String(id)]] as const), onPick: d => { setDir(Number(d)); setPick(null); }, panelClassName: 'w-56' }
    : null;
  // CIV-3160: Views moved from here to the bottom pills (statusPill above); the top bar keeps Agency, Direction and Time.
  const menus: (StudioMenu | null)[] = [
    agencyMenu,
    // CIV-2001 (Ryan chose 1): no Route chip; the top bar's search box finds a route (StudioSearch.tsx). Supersedes CIV-1878's pick.
    directionMenu,
    { key: 'band', label: timeChipLabel(bandSetting === NOW_PERIOD, band), face: timeChipContent(bandSetting === NOW_PERIOD, band), picked: timeChipValue(bandSetting === NOW_PERIOD, band), value: bandSetting, options: periodChoices(livePeriodChoices(s.periodTrips, band), { timezone: agencyEntry?.timezone }), onPick: k => setBand(k as LiveBandSetting), panelClassName: 'w-56' },
  ];

  // CIV-1828 (Ryan picked option A with B's chart: "in A the chart is bad in B the chart is good"): Right now first with
  // its places named, then the week, late departures by hour and the late stops. No trip time card.
  const byKey = (keys: readonly string[]): PanelWidget[] => keys.flatMap(k => m.routeBody?.filter(w => w.key === k) ?? []);
  // CIV-2021 (Ryan): service now, gaps and bunching now, then the week's figures, then the rest, each a section headed alike.
  // Ryan, 2026-11-27 ("Should the sparkline be at the top instead … similar to how live on main map is"): late departures
  // by hour first, where the map's card has its chart, then the destination rows, then the rest.
  const topWidgets = byKey(['late-hours']);
  const routeWidgets = byKey(['loading', 'held', 'week', 'falls-behind', 'slowest']);

  // CIV-2001: the top bar's search finds this page's routes; its results take the panel's place while it's open.
  // CIV-6094: the routes Live has data for: recorded this week, or with a vehicle out now anywhere, in view or not.
  const sent = useMemo(() => new Set([...s.routes, ...s.held].map(liveRouteNumber).concat(live.vehicles.map(v => v.routeShortName))), [s.routes, s.held, live.vehicles]);
  const regularRow = route ? findLiveRouteRow(s.routes, route) : null;
  const routeRow = regularRow ?? (route ? findLiveRouteRow(s.held, route) : null);
  const label = route ? routeLabels({ shortName: regularRow ? liveRouteNumber(regularRow) : route, longName: routeRow?.longName ?? null, mode: routeRow?.mode ?? 3, agencyName: s.agency }) : null;

  // A route by the number riders know (the search, the running routes), under the page's own key.
  const keyOfNumber = (n: string) => findLiveRouteRow([...s.routes, ...s.held], n)?.route ?? n;
  const openNumber = (n: string) => { setMeeting(null); m.openRoute(keyOfNumber(n)); };
  // CIV-6392: a click on the map's route lines, as on Live: several routes are listed, another route than the open one opens. The open
  // route's own stretch, alone or picked from that list, keeps Studio's stretch card.
  const pickMeeting = (key: string, stretch: MapPick | null) => {
    const n = routeNumberOf(key, geo);
    if (keyOfNumber(n) !== route) { openNumber(n); return; }
    setMeeting(null);
    setPick(stretch);
  };
  const onRoutes = useRef<(keys: string[], stretch: MapPick | null) => boolean>(() => false);
  onRoutes.current = (keys, stretch) => {
    closeLists();
    if (keys.length > 1) { setPick(null); setMeeting({ keys, stretch }); return true; }
    if (stretch || keyOfNumber(routeNumberOf(keys[0], geo)) === route) return false;
    openNumber(routeNumberOf(keys[0], geo));
    return true;
  };
  // CIV-6092: a stop on Live's vehicle card opens as a map stop pick opens it, its composite id split to the stop id.
  // Off screen, its card would open where nobody can see it (the map shows the route, the stop can sit far along it):
  // the map moves there as opening a vehicle moves it. Either way Follow ends, as on main Live; a stop already in view leaves the map alone.
  // A vehicle going the other way: its stops are not in the shown direction's model, so that direction becomes the
  // shown one (its card then resolves there), read from the analysis's own stop list, in the shown pills' numbering (never
  // the vehicle's, which is the map's: the TTC's two are opposite). A stop only the agency map holds leaves the direction alone.
  const openVehicleStop = (compositeId: string) => {
    const stopId = compositeId.split('::')[1] ?? compositeId;
    const stop = m.model.stops.find(s => s.stopId === stopId);
    const analysisStop = stop ? undefined : m.v3?.stops.find(s => s.stopId === stopId);
    if (analysisStop && m.ids.includes(analysisStop.directionId)) setDir(analysisStop.directionId);
    flownStop.current = stopId;
    onPick({ kind: 'stop', stopId });
    const geoStop = geo?.features.find(f => f.geometry.type === 'Point' && f.properties?.stopId === stopId);
    const geoPoint = geoStop && geoStop.geometry.type === 'Point' ? geoStop.geometry : null;
    const lonLat = stop?.lonLat ?? analysisStop?.lonLat ?? (geoPoint ? (geoPoint.coordinates as [number, number]) : null);
    if (!lonLat) { buses.endFollow?.(); return; }
    if (!bounds || lonLat[0] < bounds.w || lonLat[0] > bounds.e || lonLat[1] < bounds.s || lonLat[1] > bounds.n) buses.flyToStop?.(lonLat);
    else buses.endFollow?.();
  };

  const figures = (
    <PanelSectionsProvider headings={false}>
      <LiveGlance s={s} band={band} />
      <WidgetPanel widgets={m.summary} className="!grid-cols-1 !gap-0" />
    </PanelSectionsProvider>
  );
  const liveDot = <StudioLiveDot live={live} running={listed} />;
  const running = (only: ReadonlySet<string> | null, none: string | null = null) => <StudioRunningRoutes running={listed} feed={live} dot={liveDot} only={only} none={none} gaps={routeListGaps} onPick={openNumber} />;

  return (
    <>
      <StudioChips container={headerPortal} menus={menus} />
      <StudioLivePanel live={live} frameStyle={frameStyle} search={<StudioLiveSearch live={live} agencySlug={slug} gaps={routeListGaps} dot={liveDot} onPick={openNumber} frameStyle={frameStyle} />}>
      {meeting ? (
        <StudioRouteList ref={cardRef} keys={meeting.keys} layers={layers} agencies={agencies} day={liveAgencyDayHour(slug).day} period={band} onPick={key => pickMeeting(key, meeting.stretch)} onClose={() => setMeeting(null)} frameStyle={frameStyle} />
      ) : stopPick ? (
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={agencyName}>
          <PanelBody className="px-4 pt-4 pb-2">
            <SidebarCardShell>
              <StudioStopCard
                slug={slug} stopId={stopPick} geo={geo} mapLayers={mapLayers} agencies={agencies} day={liveAgencyDayHour(slug).day} period={band}
                recorded={m.stopGroups} recordedPeriod={studioScope(band)}
                back={{ to: BACK_TO_MAP_LABEL, onClick: () => setPick(null) }}
                onRoutePick={n => { setPick(null); openNumber(n); }}
              />
            </SidebarCardShell>
          </PanelBody>
        </StudioPanel>
      ) : route && label ? (
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={label.text}>
          <PanelBody className="px-4 pt-4 pb-2">
            <SidebarCardShell>
              {/* CIV-2021: one panel of sections (no boxes inside it), each with the shared route card's section heading. */}
              <PanelSectionsProvider>
                {/* CIV-5297: THE Live route card, as main Live draws it, with Studio's week figures in its section slot; this
                    panel's own header only while the card can't be built. */}
                <RouteRightNow buses={{ ...buses, onStopClick: openVehicleStop }} onRowLines={onRowLines} slug={slug} routeShortName={regularRow ? liveRouteNumber(regularRow) : route} direction={m.v3 ? m.shown : null} card={{
                  // CIV-6422 (CIV-6048, Ryan picked 1): the card's top as on main Live, "← Back to Live" with the agency line under it
                  // (RouteCardTitle names the agency whenever the back link doesn't).
                  back: { to: LIVE_TAB_LABEL, onClick: m.backToNetwork },
                  header: <SidebarCardHeaderBlock><SidebarCardHeader back={{ to: LIVE_TAB_LABEL, onClick: m.backToNetwork }} title={<RouteTitleName label={label} />} /></SidebarCardHeaderBlock>,
                  extra: <>
                    <WidgetPanel widgets={topWidgets} className="!grid-cols-1 !gap-0" />
                    <WidgetPanel widgets={routeWidgets} className="!grid-cols-1 !gap-0" />
                    {m.v3 && <CutoffFigures v3={m.v3} band={band} set={cutoffs} />}
                    {m.v3 && <StudioNotSeenByHour v3={m.v3} band={band} dir={m.shown} />}
                  </>,
                }} />
              </PanelSectionsProvider>
            </SidebarCardShell>
          </PanelBody>
        </StudioPanel>
      ) : (
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={agencyName} data-report-anchor="true">
          {/* CIV-5554 (Ryan: "it does not look like an agency card whatsoever"; "i thought we were basically merging this card to look
              like the normal live card"): the main map's agency card itself, with Live's figures and the routes running now in it. */}
          {agencyEntry
            ? <AgencyCard agency={agencyEntry} layers={layers} day={liveAgencyDayHour(slug).day} period={band} {...NO_LIST_FILTERS} onRouteSelect={openNumber} onInfoOpen={onInfoOpen} live={{ figures, listed: listed.names, sent, routes: running, onModeRoutes }} />
            : <PanelBody className="px-4 pt-2 pb-2">{figures}{running(null)}</PanelBody>}
        </StudioPanel>
      )}
      </StudioLivePanel>
      {m.note && <MapNote>{m.note}</MapNote>}
    </>
  );
}

/**
 * The Views pill (CIV-3160): the main map's chip (ChipMenu) in the bottom pill row, its list opening upwards. A second pick
 * of the shown view clears it, as the top bar's Measure did.
 */
function ViewsPill({ value, options, onPick }: { value: string; options: ViewOptions; onPick: (k: string) => void }) {
  const { openChip, setOpenChip, toggle, rowRef } = useChipRow<'views'>();
  const shown = options.find(([key]) => key === value)?.[1];
  return (
    <div ref={rowRef}>
      {/* CIV-5722 (Ryan: "This should be renamed to "View" then in light text like beside live here we can put the name of the
          view"): "View", then the shown view's name from the views' own labels in the top bar's light count style. */}
      <ChipMenu label={<span>{MEASURE_LABEL}{shown && <>{' '}<PillCount>{shown}</PillCount></>}</span>} active={value !== ''} open={openChip === 'views'} onToggle={() => toggle('views')} up panelClassName="" width="w-36">
        <ChipOptions value={value} onPick={k => { onPick(k); setOpenChip(null); }} options={options.map(([key, label]) => ({ key, label }))} />
      </ChipMenu>
    </div>
  );
}
