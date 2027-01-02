import { useMemo, useRef, type ReactNode } from 'react';
import { useAgencyGeo } from '../../../../hooks/useAgencyGeo';
import { useColorMode } from '../../../../hooks/useColorMode';
import { liveRouteColours } from '../../../../utils/liveRouteColours';
import { liveAgencyDayHour } from '../../../../../shared/liveScheduledHeadway';
import { LOADING_LABEL, ALL_ROUTES_LABEL, LIVE_NOISE_CAPTION, LEARN_MORE_LABEL } from '../../../../../shared/noticeCopy';
import RouteRowName from '../../../../components/RouteRowName';
import { routeLabels, vehicleModeWords } from '../../../../../shared/format';
import { liveRouteMode, liveRouteNumber, type AgencySummary } from '../../../../../shared/liveAgency';
import { DIVERSION_LINE, GAP_MEASURES, LIVE_DIVERSIONS, NOISE_RULE, liveRouteKey, nearNormalSpacingLateLine, weekDailyValues, weekForBand, type UncertainStart, type DashboardBand, type DashboardBandData, type LiveV3 } from '../../../../../shared/liveDashboard';
import { useLiveDashboard } from '../../../../hooks/useLiveDashboard';
import { datesUpToLastCounted, excludingDays, kpiTiles } from '../../../../utils/liveKpi';
import { agencyKpiTiles } from '../../../../utils/liveAgencyKpi';
import { stretchLabel } from '../../../../../shared/stopLabel';
import { TYPICAL_ADDED, GROWS_LABEL, excludingText, timeLostLine, STUDIO_LIVE_PENDING, onTimeWindowWords, lateCardNote, weekScopeText, OPEN_SERVICE_CHANGE_EVENT, LIVE_CARD_TEXT } from '../../../../../shared/liveWording';
import { PERIOD_LABELS } from '../../../../../shared/config';
import { measureLabel, routeMapModel, type MapMeasure, type MapSegment, type MapStop, type RouteMapModel } from '../routeMapModel';
import { tidyStopName } from '../../../../../shared/liveStopName';
import { STUDIO_NO_DATA } from '../../../../../shared/studioWording';
import { delayHeatPoints } from '../delayHeatModel';
import { stopCardGroups, type CardGroup } from '../stopCardModel';
import { MapCard } from '../MapCard';
import { directionStopsById } from '../DirectionStrip';
import { type RouteStripStop } from '../routeStripModel';
import Widget from './Widget';
import { type PanelWidget } from './WidgetPanel';
import OverviewList from './OverviewList';
import { rankRoutes } from '../overviewListModel';
import LateByHourSection, { routeLateDays, routeLeftOut, routeLateHours, routeLateOverall } from '../sections/LateByHourSection';
import RunTimeWidget from './RunTimeWidget';
import useNetworkData, { type ReadyRoute } from './useNetworkData';
import { WeekTable } from '../WeekTable';
import { mins } from '../sections/figures';
import { CardBackLink } from '../../../../components/CardBack';
import { withNiceNames } from '../../routeReport';
import { percentText, countText } from '../../../../../shared/numberText';
import { rankedTimeLoss, timeLossBySegment, timeLossReport, type TimeLossListRow, type TimeLossReport } from '../../../../../shared/timeLossReport';
import { useTimeLossData } from './useTimeLossReports';
import type { SpeedFile } from '../../../../../shared/liveSpeed';
import { useSpeedData } from './useSpeedData';
import SlowestStretchesWidget from './SlowestStretchesWidget';
import { rankRouteStretches } from '../../../../../shared/liveSpeedRank';
import { SLOWEST_STRETCH_ROWS_PENDING, STUCK_VIEW_SHOWN } from '../../../../../shared/rules/live';
import { SPEED_FILE_MEASURES } from '../routeMapModel';
import FallsBehindWidget from './FallsBehindWidget';
import { CardHelpNotice } from '../../../../components/Interval/cardUi';
import type { LiveDashboardResponse } from '../../../../../shared/liveDashboard';
import type { MapPick } from '../../../../context/PageMapOverlay';
import { compareRouteNumber } from '../../../../../shared/sortCompare';

/**
 * Live's page logic (CIV-1828) for Studio's Live page on the main map's frame; the old Live tool page that shared it
 * is retired (CIV-3481). It owns what the screen derives from the picks: the data, the map's model and
 * card, the sidebar's widgets, the route menu's options. The frames own where each goes.
 */

/** #1649: one empty list for every render. A new [] each render made the overlay's pill and card new too, and Studio's
 * page overlay re-rendered without end ("Maximum update depth exceeded") while a route's data was loading. */
const NONE: readonly never[] = [];

/** How many stop pairs the "Falls behind" lists show. */
export const FALLS_BEHIND_ROWS = 10;

/** The lines of a stop's card: the trimmed figures the strip's hover shows, then its extra wait where it has one. */
function stopLines(v3: LiveV3, band: DashboardBand, dir: number, stop: RouteStripStop, measure: MapMeasure, uncertain: readonly UncertainStart[]): CardGroup[] {
  const extra = v3.extraWait?.[band]?.find(x => x.directionId === dir && x.stopId === stop.stopId);
  // Delay starts: the figure the map colours by, then the stretch into this stop in the segment card's own words. Only for
  // a stop the map measures (never a terminal stretch or one with too few trips).
  const heat = measure === 'delayStarts' ? delayHeatPoints(new Map([['', v3]]), band, { only: { route: '', directionId: dir }, uncertain: () => uncertain }).find(p => p.stopId === stop.stopId) : undefined;
  // Two labelled groups (CIV-946): vehicles against their timetable, then a rider's wait against the scheduled gaps.
  return [...(heat ? [{ heading: measureLabel('delayStarts'), lines: [timeLostLine(heat.addedMin), ...segmentLines(v3.bands[band] as DashboardBandData, dir, heat.fromStopId, stop.stopId)] }] : []), ...stopCardGroups(stop, extra ? extra.extraWaitMin : null, v3.thresholds)];
}

/** The lines of a segment's card: only the segment, never its start stop. */
function segmentLines(data: DashboardBandData, dir: number, fromStopId: string, toStopId: string): string[] {
  const x = data.buildup.find(b => b.directionId === dir)?.stretches.find(t => t.fromStopId === fromStopId && t.toStopId === toStopId);
  return x && x.n > 0 ? [`${TYPICAL_ADDED} ${mins(x.medianAddedMin)}`, `${GROWS_LABEL} ${percentText(x.growShare)} of ${countText(x.n)}`] : [];
}

/** Delay starts: a segment card's "Time lost" line, the figure the map, list and panel use, when the segment ends at a measured stop. */
function keptLine(v3: LiveV3, band: DashboardBand, dir: number, toStopId: string, fromStopId: string, uncertain: readonly UncertainStart[]): string[] {
  const p = delayHeatPoints(new Map([['', v3]]), band, { only: { route: '', directionId: dir }, uncertain: () => uncertain }).find(x => x.stopId === toStopId && x.fromStopId === fromStopId);
  return p ? [timeLostLine(p.addedMin)] : [];
}

/** CIV-1828: a stop pair's card lines under "Falls behind": the report's wording for its row, nothing when it is not listed. */
function fallsBehindLines(report: TimeLossReport | undefined, band: DashboardBand, dir: number, from: string, to: string): string[] {
  const d = report?.bands[band]?.find(x => x.directionId === dir);
  const W = STUDIO_LIVE_PENDING;
  const slow = d?.slower.find(r => r.fromStopId === from && r.toStopId === to);
  if (slow) return [timeLostLine(slow.typicalMin), W.sample(slow.passes, slow.days)];
  const loose = d?.looser.find(r => r.fromStopId === from && r.toStopId === to);
  return loose ? [W.looserLine(-loose.typicalMin), W.sample(loose.passes, loose.days)] : [];
}

/**
 * CIV-4074: a Speed stretch's card lines for the time of day: its average speed and its sample (STUDIO_LIVE_PENDING), nothing
 * when it has no figure there (the map draws it dashed).
 */
function speedLines(file: SpeedFile | undefined, band: DashboardBand, dir: number, from: string, to: string): string[] {
  const s = file?.stretches.find(x => x.directionId === dir && x.fromStopId === from && x.toStopId === to);
  const kmh = s && !s.notMeasured && band !== 'all' ? s.kmh[band] : null;
  if (!s || kmh == null || band === 'all') return [];
  // CIV-4074: its stuck time there, where the file has it (STUCK_TIME, a trial): minutes per trip, then the share of trips.
  const stuck = s.stuck?.[band];
  const stuckLines = STUCK_VIEW_SHOWN && stuck && stuck.minPerTrip > 0 ? [STUDIO_LIVE_PENDING.stuckLine(stuck.minPerTrip), STUDIO_LIVE_PENDING.stuckShare(stuck.share), ...(stuck.redLightShare ? [STUDIO_LIVE_PENDING.stuckRedLight(stuck.redLightShare)] : [])] : [];
  return [STUDIO_LIVE_PENDING.speedLine(kmh), ...stuckLines, STUDIO_LIVE_PENDING.speedSample(s.trips[band] ?? 0, s.weekdays)];
}

/** What the route's week figures cover (the Run time tile's own scope wording). */
const BOTH_DIRECTIONS = 'both directions';
/**
 * Studio's section notes (CIV-3159, Ryan: "The placement of 'both directions' differs so much lol"): the map's route card,
 * whose chart covers both directions too, names no scope, so Studio's sections don't either; the time of day stays.
 */
export const studioScope = (band: DashboardBand): string | undefined => (band === 'all' ? undefined : PERIOD_LABELS[band]);
/**
 * A picked route's week figures. Run time is its main pattern's alone (CIV-945: short turns and branches no longer blur
 * it; each has its own row in the Run time card), where the file has it.
 */
// Run time is already the main pattern's (fetchLiveDashboard, #1149).
// CIV-1459: the picked time of day's two weeks; none when the file has no figures for it (never the whole day's in their place).
const weekly = (v3: LiveV3, band: DashboardBand, inStudio = false) => { const w = weekForBand(v3.weekly, band); return w ? kpiTiles(w, band === 'all' ? weekDailyValues(v3) : {}, undefined, { oneBunchingFigure: inStudio, typicalGap: inStudio, window: v3.thresholds }) : []; };

/** The network's summary, on the left with no route picked: the week's figures as one-line rows, (late departures by hour show for a picked route only). */
/** The week table's grey-colour line and the bunching note: the Live tool page shows both under the table; Studio has them in About. */
const weekCaptions = (inStudio: boolean) => inStudio ? { aboutLive: true } : { caption: LIVE_NOISE_CAPTION, captionTitle: NOISE_RULE };

/**
 * CIV-5554 (Ryan: "4 different notices"): Studio's week tables, the network's and a route's (CIV-6048), have one note: the late
 * limit, then the days left out, in their own words. Elsewhere the two keep their own places.
 */
export function weekNotes(left: { text: string | null; title?: string | null }, lateNote: string | null, inStudio: boolean): { excluding: string | null; excludingTitle?: string; lateNote: string | null } {
  const days = left.title ?? left.text;
  if (inStudio && lateNote && days) return { excluding: null, lateNote: `${lateNote} ${days}.` };
  return { excluding: left.text, excludingTitle: left.title ?? undefined, lateNote };
}

function summaryWidgets(s: AgencySummary, band: DashboardBand, inStudio: boolean, lateNote: string | null): PanelWidget[] {
  const weekLeft = excludingDays(s.weekly);
  const tiles = agencyKpiTiles(s, band, { oneBunchingFigure: inStudio });
  return [
    ...(tiles.length ? [{ key: 'week', size: 'medium' as const, node: <WeekTable tiles={tiles} narrow={inStudio} {...weekCaptions(inStudio)} {...weekNotes(weekLeft, lateNote, inStudio)} /> }] : []),
  ];
}


/** The figures for a route, in the one left panel: the week's figures in the same table as the network's, then the run time strip, late by hour and the worst stops. A picked stop or segment shows in the map popover only. */
function routeWidgets({ v3, dir, band, route, inStudio, held, lateNote, agency, routeType }: {
  v3: LiveV3; dir: number; band: DashboardBand; route: string; inStudio: boolean;
  /** CIV-5991: the route's GTFS route_type, for the vehicle word in the near-normal spacing line ("a bus", "a train"). */
  routeType?: number;
  /** CIV-2021: a held route's line, read at the top of the week's figures (it says which of them are hidden). */
  held?: string | null;
  /** CIV-3478: the agency, to find the stored diversion behind a diversion-held line. */
  agency: string;
  /** CIV-2222 line B (N133), for an agency with no published on-time window. */
  lateNote: string | null;
}): PanelWidget[] {
  const hours = routeLateHours(v3);
  const hasRunTime = !!v3.runningTime?.bands[band]?.[String(dir)];
  const weekTiles = weekly(v3, band, inStudio);
  // CIV-3478: the diversion line carries a Learn more that opens the Service change explainer, filled in from the stored diversion.
  const diversionKey = held === DIVERSION_LINE && LIVE_DIVERSIONS[liveRouteKey(agency, route)] ? liveRouteKey(agency, route) : null;
  const onHeldLearnMore = diversionKey ? () => window.dispatchEvent(new CustomEvent(OPEN_SERVICE_CHANGE_EVENT, { detail: diversionKey })) : undefined;
  // CIV-5991: spacing near normal yet many trips count as late: the shared line leads the week's figures (the MCP's route_reliability carries the same line for this band).
  const spacingLine = nearNormalSpacingLateLine(v3, band, vehicleModeWords(routeType));
  // CIV-5473: that line gives the typical gap itself (weekdays), so the table's Typical gap row (all seven days) steps aside: one spacing figure, said once.
  const tiles = spacingLine ? weekTiles.filter(k => k.key !== 'typicalGap') : weekTiles;
  const weekLeft = excludingDays(v3.weekly);
  // #1490: the panel names the left-out days once; late by hour adds its own note only when its days differ from the week table's.
  const hourLeft = routeLeftOut(v3);
  const hourLeftShown = excludingText(hourLeft) === weekLeft.text ? undefined : hourLeft;
  return [
    // The week's figures cover the whole route (both directions), while Run time and the stops follow the direction pills.
    ...(tiles.length ? [{ key: 'week', size: 'medium' as const, node: <WeekTable tiles={tiles} narrow={inStudio} period={inStudio ? LIVE_CARD_TEXT.recorded(studioScope(band)) : undefined} noteBehindLink={inStudio} label={spacingLine ?? undefined} scope={inStudio ? undefined : weekScopeText(`${route} · ${BOTH_DIRECTIONS}`, band === 'all' ? null : PERIOD_LABELS[band])} {...weekCaptions(inStudio)} {...weekNotes(weekLeft, lateNote, inStudio)} lead={held} onLeadLearnMore={onHeldLearnMore} /> }] : []),
    ...(!tiles.length && held ? [{ key: 'held', size: 'medium' as const, node: <CardHelpNotice message={held} actionLabel={onHeldLearnMore ? LEARN_MORE_LABEL : undefined} onLearnMore={onHeldLearnMore} /> }] : []),
    ...(hasRunTime ? [{ key: 'run-time', size: 'medium' as const, node: <RunTimeWidget v3={v3} dir={dir} band={band} /> }] : []),
    ...(hours.length ? [{ key: 'late-hours', size: 'medium' as const, node: <LateByHourSection chart="mini" hours={hours} band={band} overall={routeLateOverall(v3)} days={routeLateDays(v3)} leftOut={hourLeftShown} notMatched={v3.weekly?.notMatched} scope={inStudio ? undefined : BOTH_DIRECTIONS} period={inStudio ? LIVE_CARD_TEXT.recorded(studioScope(band)) : undefined} height={40} /> }] : []),
  ];
}

/** The panel while a picked route's figures are on their way: the page's own word and soft grey blocks where the figures will be. */
function LoadingWidget() {
  return (
    <Widget title={LOADING_LABEL} size="medium">
      <div aria-busy="true" className="flex flex-col gap-3">
        {[40, 72, 56].map(h => <div key={h} className="rounded-lg bg-[var(--bg-btn-hover)]" style={{ height: h }} />)}
      </div>
    </Widget>
  );
}


export interface LiveBodyInput {
  agency: string; agencyName: string; s: AgencySummary;
  route: string | null; setRoute: (r: string | null) => void; dir: number | null; setDir: (d: number | null) => void;
  band: DashboardBand; /** Null: no measure chosen, a plain map and a names-only route list (CIV-1889). */ measure: MapMeasure | null; pick: MapPick | null; setPick: (p: MapPick | null) => void;
  /** Studio: the week table's explanation lines live in its About panel, with a Learn more link (Ryan, 2026-11-19). */ inStudio?: boolean;
}

/** CIV-2000: a held route's file as Studio reads it: its gaps-only figures, with why its delays are hidden. */
function heldAsReady(d: LiveDashboardResponse, agency: string): ReadyRoute | null {
  if (d.status === 'ready') return d;
  if (d.status !== 'held' || !d.v3 || !d.route) return null;
  return { status: 'ready', agency: d.agency ?? agency, route: d.route, routeTitle: null, generatedAt: d.generatedAt ?? '', replacementBuses: false, v3: d.v3, note: null, uncertainStart: [], held: d.line ?? d.reason };
}

export interface LiveBodyModel {
  routes: string[];
  /** CIV-2000: the picked route is held (Studio): only the gap measures and figures, with the line saying why. */
  held: boolean;
  /** The picked route's loaded figures (the previous route's until the new one's arrive), or null. */
  ready: ReadyRoute | null;
  v3: LiveV3 | null;
  /** The route's directions, in order, and the one shown. */
  ids: number[];
  shown: number;
  model: RouteMapModel;
  heat: ReturnType<typeof delayHeatPoints> | null;
  anchor: [number, number] | null;
  card: ReactNode;
  /** The picked stop's recorded figures (CIV-6285); null with no stop picked or no figures for it. */
  stopGroups: CardGroup[] | null;
  /** The sidebar: a route's widgets (with the way back first), or null with no route picked. */
  routePanel: PanelWidget[] | null;
  /** The same without the way back, for a frame with its own (the main map's card header). */
  routeBody: PanelWidget[] | null;
  /** "Falls behind" with no route picked: its list, then the summary. */
  networkLossWidget: PanelWidget | null;
  summary: PanelWidget[];
  overview: ReactNode;
  /** The route menu's choices: All routes, then the panel list's routes in its order. */
  routeOptions: ReadonlyArray<readonly [string, ReactNode] | readonly [string, ReactNode, string]>;
  /** The days the data covers (the picked route's, or the network summary's week) and the route they are for. */
  dataDates: readonly string[];
  /** Every day the network's route files cover (the agency's days of data), oldest first; empty until they load. */
  networkDates: readonly string[];
  dataRoute: string;
  /** The map's note, for the delay-based measures; undefined otherwise. */
  note: ReactNode | undefined;
  /** What the map's frame is keyed on: a new one frames what is drawn. */
  frameKey: string;
  /** A click on the map: with no route picked, a segment opens its route; otherwise it is the pick. */
  onMapPick: (p: MapPick | null) => void;
  loadingRoute: boolean;
  backToNetwork: () => void;
  /** A row of a ranked list opens its route. */
  openRoute: (r: string) => void;
}

export function useLiveBody({ agency, agencyName, s, route, setRoute, dir, setDir, band, measure: picked0, pick, setPick, inStudio = false }: LiveBodyInput): LiveBodyModel {
  const routes = useMemo(() => s.routes.map(r => r.route), [s]);
  // CIV-6170: the network's lines, and its figures once a measure reads them (falls behind and speed have files of their own).
  const { network: networkV3, done: networkDone } = useNetworkData(agency, routes, band, picked0 != null && picked0 !== 'fallsBehind' && !SPEED_FILE_MEASURES.has(picked0));
  // An open route loads its own whole file. Until the new route's
  // data is there the previous route's stays on screen and is swapped in place (no blank panel, no map jump).
  const own = useLiveDashboard(route ? agency : null, route);
  // CIV-2000: Studio also opens a held route, on its gaps-only figures.
  // Kept as one object per load: a fresh held route each render re-ran the map's model and looped Studio's overlay effect.
  const ownReady = useMemo(() => (own.kind === 'done' ? (inStudio ? heldAsReady(own.data, agency) : own.data.status === 'ready' ? own.data : null) : null), [own, inStudio, agency]);
  const fetched = route && ownReady && ownReady.route === route ? ownReady : null;
  const fresh: ReadyRoute | null = route ? fetched : null;
  const last = useRef<ReadyRoute | null>(null);
  if (fresh) last.current = fresh;
  // #1648: the open route's own load finished with nothing to draw (no Live analysis, or held): the map shows the network
  // and frames it, never the previous route's lines, and never waits for data that isn't coming.
  const noRouteData = !!route && !fresh && (own.kind === 'error' || (own.kind === 'done' && own.data.status !== 'ready'));
  const ready: ReadyRoute | null = route && !noRouteData ? fresh ?? last.current : null;
  const held = !!ready?.held;
  // The computations below need a measure; with none chosen the map draws every segment grey and the list shows names only.
  // A held route has only the measures read from gaps (CIV-2000).
  const chosen = held && picked0 && !GAP_MEASURES.has(picked0) ? null : picked0;
  const measure: MapMeasure = chosen ?? 'late';
  const v3 = useMemo(() => { if (!ready) return null; try { return withNiceNames(ready.v3); } catch { return ready.v3; } }, [ready]);
  // CIV-1828 "Falls behind": every route's stop pairs (the time-loss report), loaded only for that measure.
  const fallsBehind = measure === 'fallsBehind';
  const lossData = useTimeLossData(agency, routes, fallsBehind);
  const lossReports = useMemo(() => new Map<string, TimeLossReport>([...lossData].map(([r, d]) => [r, timeLossReport(d, [band])])), [lossData, band]);
  // CIV-4074 "Speed" (Studio only): Speed files, loaded only for that measure: the open route's alone, else every route's.
  const speedOn = SPEED_FILE_MEASURES.has(measure);
  const speedRoutes = useMemo(() => (route ? [route] : routes), [route, routes]);
  const speedData = useSpeedData(agency, speedRoutes, speedOn);
  const ids = v3 ? Object.keys(v3.directionLabels).map(Number).sort((a, b) => a - b) : [];
  const shown = v3 ? (dir != null && ids.includes(dir) ? dir : ids[0]) : 0;
  const uncertain = ready?.uncertainStart ?? NONE;
  const stops = useMemo(() => (v3 ? directionStopsById(v3, shown, band, uncertain) : new Map<string, RouteStripStop>()), [v3, shown, band]); // eslint-disable-line react-hooks/exhaustive-deps
  const measured: RouteMapModel = useMemo(() => {
    const loss = (r: string, d: number) => { const x = lossData.get(r); return x ? timeLossBySegment(x, band, d) : undefined; };
    if (v3) return routeMapModel(v3, shown, band, measure, uncertain, route ? loss(route, shown) : undefined, route ? speedData.get(route) : undefined);
    const segments: MapSegment[] = [];
    for (const [r, n3] of networkV3) {
      const dirs = Object.keys(n3.directionLabels).map(Number).sort((a, b) => a - b);
      dirs.forEach((d, k) => { for (const seg of routeMapModel(n3, d, band, measure, [], loss(r, d), speedData.get(r)).segments) segments.push({ ...seg, route: r, label: r, directionId: d, offset: dirs.length > 1 ? (k === 0 ? 2.5 : -2.5) : 0 }); });
    }
    return { directionId: 0, segments, stops: [] };
  }, [v3, shown, band, measure, networkV3, lossData, speedData]); // eslint-disable-line react-hooks/exhaustive-deps
  // CIV-2191: with no measure, each route's line takes its main-map frequency colour for the period it is now there.
  const geo = useAgencyGeo(agency);
  const colorMode = useColorMode();
  // CIV-5470: the band shown, on the agency's day now (liveAgencyDayHour).
  const { day: dayNow, hour: hourNow } = liveAgencyDayHour(agency);
  const colours = useMemo(() => (chosen ? null : liveRouteColours(geo, routes, { band, hour: hourNow, day: dayNow }, colorMode)), [chosen, geo, routes, band, hourNow, dayNow, colorMode]);
  // CIV-6092: a picked stop the route's figures don't hold (the 504's King St West stops while its recorded weeks follow the
  // Queen St detour): drawn and picked from the agency's map, its card saying there is no data rather than never opening.
  const mapOnlyStop = useMemo((): MapStop | null => {
    // Never while the route's figures are still loading: they may hold it.
    if (pick?.kind !== 'stop' || (route && !v3 && !noRouteData) || v3?.stops.some(x => x.stopId === pick.stopId)) return null;
    const at = geo?.features.find(f => f.geometry.type === 'Point' && String(f.properties?.stopId) === pick.stopId);
    return at?.geometry.type === 'Point' ? { stopId: pick.stopId, name: tidyStopName(String(at.properties?.stopName ?? '')), lonLat: at.geometry.coordinates as [number, number], value: null, step: null, n: 0 } : null;
  }, [pick, route, v3, noRouteData, geo]);
  const routeModel: RouteMapModel = useMemo(() => chosen ? measured : {
    ...measured,
    segments: measured.segments.map(x => ({ ...x, value: null, step: null, color: colours?.get(x.route ?? route ?? '') })),
    stops: measured.stops.map(x => ({ ...x, value: null, step: null })),
  }, [measured, chosen, colours, route]);
  const model = useMemo(() => (mapOnlyStop ? { ...routeModel, stops: [...routeModel.stops, mapOnlyStop] } : routeModel), [routeModel, mapOnlyStop]);
  const heat = useMemo(() => {
    if (measure !== 'delayStarts') return null;
    if (v3 && route) return delayHeatPoints(new Map([[route, v3]]), band, { only: { route, directionId: shown }, uncertain: () => uncertain });
    return v3 ? null : delayHeatPoints(networkV3, band);
  }, [measure, v3, route, shown, band, networkV3]); // eslint-disable-line react-hooks/exhaustive-deps
  const bandData = v3 ? (v3.bands[band] as DashboardBandData) : null;
  const anchor: [number, number] | null = pick?.kind === 'stop'
    ? model.stops.find(x => x.stopId === pick.stopId)?.lonLat ?? null
    : pick?.kind === 'segment' ? (() => { const c = model.segments.find(x => x.fromStopId === pick.fromStopId && x.toStopId === pick.toStopId)?.coordinates; return c ? c[Math.floor(c.length / 2)] : null; })() : null;
  const picked = pick?.kind === 'stop' ? stops.get(pick.stopId) : undefined;
  // CIV-6285: the picked stop's recorded figures, for Studio's panel (the main map's stop card, these under it).
  const stopGroups = useMemo(() => (v3 && bandData && picked ? stopLines(v3, band, shown, picked, measure, uncertain) : null), [v3, bandData, picked, band, shown, measure, uncertain]); // eslint-disable-line react-hooks/exhaustive-deps
  // Memoised: a frame that hands the card to a context (Studio's page overlay) must not see a new one every render.
  const card = useMemo(() => mapOnlyStop ? <MapCard title={mapOnlyStop.name} lines={[STUDIO_NO_DATA]} />
    : v3 && bandData
    ? pick?.kind === 'segment' ? <MapCard title={stretchLabel(stops.get(pick.fromStopId)?.name ?? pick.fromStopId, stops.get(pick.toStopId)?.name ?? pick.toStopId)} lines={speedOn ? speedLines(route ? speedData.get(route) : undefined, band, shown, pick.fromStopId, pick.toStopId) : fallsBehind ? fallsBehindLines(route ? lossReports.get(route) : undefined, band, shown, pick.fromStopId, pick.toStopId) : [...(measure === 'delayStarts' ? keptLine(v3, band, shown, pick.toStopId, pick.fromStopId, uncertain) : []), ...segmentLines(bandData, shown, pick.fromStopId, pick.toStopId)]} />
      : picked ? <MapCard title={picked.name} groups={stopLines(v3, band, shown, picked, measure, uncertain)} /> : null
    : null, [mapOnlyStop, v3, bandData, pick, picked, stops, band, shown, measure, uncertain, fallsBehind, route, lossReports, speedOn, speedData]); // eslint-disable-line react-hooks/exhaustive-deps
  // CIV-2222 line B: an agency that publishes no on-time window says which limit Late uses (N133), with Learn more (E11).
  // CIV-5473: every agency's Late line says its limit; why (N133's no-published-window reason) is behind Learn more.
  const lateNote = useMemo(() => lateCardNote(onTimeWindowWords(agency)), [agency]);
  const summary = useMemo(() => summaryWidgets(s, band, inStudio, lateNote), [s, band, inStudio, lateNote]);
  // CIV-1828: a "Falls behind" row opens its route, direction and stop pair.
  const openLossRow = (x: TimeLossListRow) => { setRoute(x.route); setDir(x.directionId); setPick({ kind: 'segment', fromStopId: x.row.fromStopId, toStopId: x.row.toStopId }); };
  const lossDates = (r?: string) => { const ds = r ? lossData.get(r)?.dates : [...lossData.values()].flatMap(d => d.dates); return [...new Set(ds ?? [])].sort(); };
  const networkLoss = fallsBehind && !route ? rankedTimeLoss(lossReports, band, FALLS_BEHIND_ROWS) : null;
  const routeLoss = fallsBehind && route && lossReports.has(route) ? rankedTimeLoss(new Map([[route, lossReports.get(route)!]]), band, FALLS_BEHIND_ROWS) : null;
  const networkLossWidget: PanelWidget | null = networkLoss ? { key: 'falls-behind', size: 'medium', node: <FallsBehindWidget label={STUDIO_LIVE_PENDING.fallsBehindPill} slower={networkLoss.slower} looser={networkLoss.looser} showRoute dates={lossDates()} onPick={openLossRow} /> } : null;
  const routeLossWidget: PanelWidget | null = routeLoss && route ? { key: 'falls-behind', size: 'medium', node: <FallsBehindWidget label={`${route} · ${STUDIO_LIVE_PENDING.fallsBehindPill}`} slower={routeLoss.slower} looser={routeLoss.looser} showRoute={false} dates={lossDates(route)} onPick={openLossRow} /> } : null;
  // CIV-4074 (Ryan: "where does route X get stuck at PM peak?"): with Speed or Stuck on, the route's slowest stretches for the
  // time of day (all day: each stretch's slowest part of the day), from the MCP's ranking; a row opens its stretch on the map.
  const routeSpeed = speedOn && route ? speedData.get(route) : undefined;
  const slowest = routeSpeed ? rankRouteStretches(routeSpeed.stretches, band === 'all' ? null : band).slowest.slice(0, SLOWEST_STRETCH_ROWS_PENDING) : [];
  const slowestWidget: PanelWidget | null = slowest.length ? { key: 'slowest', size: 'medium', node: <SlowestStretchesWidget rows={slowest} demoMinWeekdays={routeSpeed?.minWeekdays} onPick={x => { setDir(x.directionId); setPick({ kind: 'segment', fromStopId: x.fromStopId, toStopId: x.toStopId }); }} /> } : null;
  const backToNetwork = () => { setRoute(null); setDir(null); setPick(null); };
  // One panel, on the left: the network's overview with no route picked; the route's own figures once one is picked, with a way back.
  // CIV-1821: the main map's way back from a route (CardBackLink: small and muted, not a big link over the map).
  const back: PanelWidget = { key: 'back', size: 'medium', node: <CardBackLink onClick={backToNetwork}>{agencyName}</CardBackLink> };
  const routeBody: PanelWidget[] | null = !route ? null
    : v3 && ready ? [...(routeLossWidget ? [routeLossWidget] : []), ...(slowestWidget ? [slowestWidget] : []), ...routeWidgets({ v3, dir: shown, band, route: ready.route, inStudio, held: ready.held, lateNote, agency: ready.agency, routeType: liveRouteMode(s, ready.route) })]
    : own.kind === 'loading' ? [{ key: 'loading', size: 'medium' as const, node: <LoadingWidget /> }] : [];
  const routePanel = routeBody && [back, ...routeBody];

  const showNote = chosen != null && ready?.note && (measure === 'late' || measure === 'runTime' || measure === 'delayStarts');
  // Each route as the list rows show it: the number in bold, the name regular, no dash (Ryan, CIV-1117 row 5).
  // One label build for both lists (the ranked routes and Studio's held ones), so they read alike (CIV-984 guard).
  const routeOption = (key: string, shortName: string, longName: string | null | undefined, mode: number | null | undefined) => {
    const l = routeLabels({ shortName, longName: longName ?? null, mode: mode ?? 3, agencyName: s.agency });
    return [key, <RouteRowName key={key} shortName={l.primary} name={l.secondary} />, l.text] as const;
  };
  const routeOptions = useMemo(() => [['', ALL_ROUTES_LABEL] as const, ...rankRoutes(s, networkV3, chosen ?? 'fallsBehind', band).map(({ r }) => routeOption(r.route, liveRouteNumber(r), r.longName, r.mode)),
  // CIV-2000 (Ryan: Studio always lists held routes): after the ranked ones, by number.
  ...(inStudio ? [...s.held].sort((a, b) => compareRouteNumber(a.route, b.route)).map(h => routeOption(h.route, h.route, h.longName, h.mode)) : [])], [s, networkV3, chosen, band, inStudio]); // eslint-disable-line react-hooks/exhaustive-deps
  const openRoute = (r: string) => { setRoute(r); setPick(null); };
  // #1924: "Data up to" names the last day the figures count, never a trailing day the table says it excluded.
  const dataDates = useMemo(() => (v3 ? datesUpToLastCounted(v3.window.dates, v3.weekly?.thisWeek) : route ? NONE : s.weekly ? datesUpToLastCounted(s.weekly.thisWeek.dates, s.weekly.thisWeek) : NONE), [v3, route, s.weekly]);
  const overview = <OverviewList s={s} measure={chosen} band={band} route={route} network={networkV3} onPick={openRoute} />;
  // #1748: an empty-map click or Escape (a null pick) dismisses the selection as the main map does (dismissMapSelection):
  // the picked stop or segment and the open route go together, back to the network.
  const onMapPick = (p: MapPick | null) => {
    if (!p) { if (route) backToNetwork(); else setPick(null); return; }
    if (!route && p.kind === 'segment' && p.route) setRoute(p.route); else setPick(p);
  };
  return {
    routes, held, ready, v3, ids, shown, model, heat, anchor, card, stopGroups, routePanel, routeBody, networkLossWidget, summary, overview, routeOptions,
    networkDates: [...new Set([...networkV3.values()].flatMap(b => b.window.dates))].sort(),
    dataDates, dataRoute: v3 ? ready?.route ?? '' : '',
    note: showNote ? ready!.note : undefined,
    frameKey: ready && route ? `route-${ready.route}` : noRouteData && networkDone ? `route-${route}` : `network-${networkDone ? 'all' : 'loading'}`,
    onMapPick, loadingRoute: own.kind === 'loading', backToNetwork, openRoute,
  };
}
