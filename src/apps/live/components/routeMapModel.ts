/**
 * What the planner map draws for one route and direction: each segment between two consecutive stops, and each stop, with
 * a value for the chosen measure and the colour step it falls in. A stop measure (late, bunching, extra wait) colours the
 * segment that leaves the stop; run time colours a segment by the minutes it adds. A value that is not measured (a branch
 * stop's bunching, an infrequent stop's extra wait) has no step and draws grey. Lines come from `v3.segmentLines` when the
 * analysis has them (street lines), else straight between stops.
 */
import { liveBandData, type DashboardBand, type LiveV3, type UncertainStart } from '../../../../shared/liveDashboard';
import { nameCase } from '../../../../shared/format';
import { stretchLabel } from '../../../../shared/stopLabel';
import { delayHeatPoints } from './delayHeatModel';
import { BUNCHING_STEP_LIMITS } from './routeStripModel';
import { BUNCHING_LABEL, EXTRA_WAIT_LABEL, LATE_LABEL, TRIP_TIME_LABEL } from '../../../../shared/liveWording';
import { DELAY_STARTS_LABEL, STUDIO_LIVE_PENDING } from '../../../../shared/liveWording';
import { SPEED_MAP_STEPS_KMH_PENDING, STUCK_MAP_STEPS_MIN_PENDING, STUCK_VIEW_SHOWN } from '../../../../shared/rules/live';
import type { SpeedFile } from '../../../../shared/liveSpeed';
import { lineEndStops, touchesLineEnd } from '../../../../shared/liveSpeedRank';
import { TIME_LOSS_LIST_FROM_SEC, TIME_LOSS_RED_FROM_SEC } from '../../../../shared/timeLossReport';

/**
 * `fallsBehind` (CIV-1828, Studio's Live page): each stop pair by how much longer it takes than scheduled (the time-loss report's rows).
 * `speed` (CIV-4074, Studio only): each Speed stretch by vehicles' average km/h (the route's Speed file, shared/liveSpeed.ts).
 * `stuck` (CIV-4074, Studio only): each Speed stretch by the minutes per trip vehicles stood still there (STUCK_TIME).
 */
export type { MapMeasure } from '../../../../shared/liveTypes';
import type { MapMeasure } from '../../../../shared/liveTypes';
/** CIV-4074: the measures read from a route's Speed file (its stretches, not stop pairs); no one figure per route. */
export const SPEED_FILE_MEASURES: ReadonlySet<MapMeasure> = new Set(['speed', 'stuck']);
/** The measure switch, in order, with the labels the tiles already use. */
export const MEASURES: ReadonlyArray<readonly [MapMeasure, string]> = [['late', LATE_LABEL], ['runTime', TRIP_TIME_LABEL], ['extraWait', EXTRA_WAIT_LABEL], ['bunching', BUNCHING_LABEL]];
/** "Delays start" is the CIV-942 heatmap: its own toggle on the map, not in the switch (the top bar has no room for a fifth pill). Its name is DELAY_STARTS_LABEL (CIV-1602). */
export { DELAY_STARTS_LABEL };
/**
 * CIV-1828: Studio's Live page leads with the stop-to-stop timetable measure (where vehicles fall behind the schedule).
 * CIV-2924 (Ryan, 2026-11-27, "1"): it is Studio's one "Lateness" entry, so the delay-starts heatmap leaves Studio's menu.
 */
export const STUDIO_MAP_MEASURES: ReadonlyArray<readonly [MapMeasure, string]> = [['fallsBehind', STUDIO_LIVE_PENDING.fallsBehindPill], ['speed', STUDIO_LIVE_PENDING.speedPill], ...(STUCK_VIEW_SHOWN ? [['stuck', STUDIO_LIVE_PENDING.stuckPill] as const] : []), ...MEASURES];
export const measureLabel = (m: MapMeasure): string => (m === 'delayStarts' ? DELAY_STARTS_LABEL : m === 'fallsBehind' ? STUDIO_LIVE_PENDING.fallsBehindPill : m === 'speed' ? STUDIO_LIVE_PENDING.speedPill : m === 'stuck' ? STUDIO_LIVE_PENDING.stuckPill : MEASURES.find(([k]) => k === m)![1]);

/** Step cutoffs per measure: below the first is step 0, below the second step 1, else step 2. Late and bunching are shares; run time and extra wait are minutes. */
export const MAP_STEP_LIMITS: Record<MapMeasure, readonly [number, number]> = {
  late: [0.1, 0.2],
  // The strips' bunching steps, so the map and the strips colour a stop the same.
  bunching: BUNCHING_STEP_LIMITS,
  runTime: [0.5, 1.5],
  extraWait: [1, 2],
  // Minutes added since the previous stop: across the analysed routes 90% of stretches add under 0.3 min, 95% under 0.5.
  delayStarts: [0.25, 0.5],
  // The time-loss report's own steps: listed (amber) from 30 s, red from 60 s, in minutes.
  fallsBehind: [TIME_LOSS_LIST_FROM_SEC / 60, TIME_LOSS_RED_FROM_SEC / 60],
  // km/h, the other way round: slower is worse, so under the first is red and under the second amber (mapStep).
  speed: [SPEED_MAP_STEPS_KMH_PENDING.red, SPEED_MAP_STEPS_KMH_PENDING.amber],
  // Minutes stood still per trip: from the first amber, from the second red.
  stuck: [STUCK_MAP_STEPS_MIN_PENDING.amber, STUCK_MAP_STEPS_MIN_PENDING.red],
};
/** Measures where a lower value is worse (their steps count down). */
const LOWER_IS_WORSE: ReadonlySet<MapMeasure> = new Set(['speed']);

export type MapStep = 0 | 1 | 2;
export const mapStep = (measure: MapMeasure, value: number | null): MapStep | null => {
  if (value == null || Number.isNaN(value)) return null;
  const [a, b] = MAP_STEP_LIMITS[measure];
  if (LOWER_IS_WORSE.has(measure)) return value < a ? 2 : value < b ? 1 : 0;
  return value < a ? 0 : value < b ? 1 : 2;
};

export interface MapStop { stopId: string; name: string; lonLat: [number, number]; value: number | null; step: MapStep | null; n: number }
/** `route` and `offset` are set when several routes share one map (the network): a click then picks the route, and the two directions are drawn side by side. */
export interface MapSegment { fromStopId: string; toStopId: string; coordinates: [number, number][]; value: number | null; step: MapStep | null; route?: string; offset?: number; /** "A to B", for the map's hover. */ label?: string; /** CIV-2191: with no measure, the route's main-map frequency colour now (liveRouteColours); none draws grey. */ color?: string; /** CIV-5476: on the network, the segment's direction (the analysis's number). */ directionId?: number; /** CIV-5735: where an unpicked route's two directions share one line, the higher rank draws on top (the step, or Frequency's live gap: the less frequent direction). */ rank?: number }
export interface RouteMapModel { directionId: number; segments: MapSegment[]; stops: MapStop[] }

const key = (a: string, b: string) => `${a}>${b}`;

/** The route's consecutive stop pairs along every regular pattern (the main one only for an older file), each once. */
function stopPairs(v3: LiveV3, directionId: number, mainOrder: string[]): Array<[string, string]> {
  const lists = v3.patterns?.[String(directionId)]?.map(p => p.stops.map(s => s.stopId)) ?? [mainOrder];
  const seen = new Set<string>();
  const out: Array<[string, string]> = [];
  for (const list of lists) for (let i = 0; i + 1 < list.length; i++) { const k = key(list[i], list[i + 1]); if (!seen.has(k)) { seen.add(k); out.push([list[i], list[i + 1]]); } }
  return out;
}

/**
 * `timeLoss`: for `fallsBehind`, each measured stop pair's typical extra running time in seconds, keyed "from>to" (timeLossBySegment).
 * `speed`: for `speed`, the route's Speed file; its stretches (several stops long, with their own lines) replace the stop pairs.
 */
export function routeMapModel(v3: LiveV3, directionId: number, band: DashboardBand, measure: MapMeasure, uncertain: readonly UncertainStart[] = [], timeLoss?: ReadonlyMap<string, number>, speed?: SpeedFile): RouteMapModel {
  const bandData = liveBandData(v3, band);
  const stopsHere = bandData.stops.filter(s => s.directionId === directionId);
  const byId = new Map(stopsHere.map(s => [s.stopId, s]));
  const mainOrder = stopsHere.filter(s => s.order >= 0).sort((a, b) => a.order - b.order).map(s => s.stopId);
  const bunchById = new Map((v3.bunching.find(b => b.directionId === directionId)?.bands[band]?.stops ?? []).map(s => [s.stopId, s]));
  const waitById = new Map((v3.extraWait?.[band] ?? []).filter(s => s.directionId === directionId).map(s => [s.stopId, s]));
  const stretchBy = new Map((bandData.buildup.find(b => b.directionId === directionId)?.stretches ?? []).map(s => [key(s.fromStopId, s.toStopId), s]));
  const lines = new Map((v3.segmentLines?.[String(directionId)] ?? []).map(l => [key(l.from, l.to), l.coordinates]));
  const heatById = measure === 'delayStarts' ? new Map(delayHeatPoints(new Map([['', v3]]), band, { only: { route: '', directionId }, uncertain: () => uncertain }).map(p => [p.stopId, p])) : null;

  const stopValue = (stopId: string): number | null => {
    const s = byId.get(stopId);
    if (!s || s.n === 0) return null;
    switch (measure) {
      case 'late': return s.lateShare;
      case 'bunching': { const b = bunchById.get(stopId); return b && b.n > 0 ? b.badShare : null; }
      case 'extraWait': { const w = waitById.get(stopId); return w ? Math.max(0, w.extraWaitMin) : null; }
      case 'delayStarts': return heatById!.get(stopId)?.addedMin ?? null;
      default: return null;
    }
  };
  const segmentValue = (from: string, to: string): number | null => {
    if (measure === 'runTime') { const s = stretchBy.get(key(from, to)); return s && s.n > 0 ? Math.max(0, s.medianAddedMin) : null; }
    if (measure === 'fallsBehind') { const sec = timeLoss?.get(key(from, to)); return sec == null ? null : Math.max(0, sec) / 60; }
    // Delay starts colours the stops only; the lines stay neutral (the heat is the map's one colour scale).
    return measure === 'delayStarts' ? null : stopValue(from);
  };

  const stops: MapStop[] = stopsHere.filter(s => s.lonLat && (mainOrder.includes(s.stopId) || v3.patterns?.[String(directionId)]?.some(p => p.stops.some(x => x.stopId === s.stopId)))).map(s => {
    const value = measure === 'runTime' || measure === 'fallsBehind' || SPEED_FILE_MEASURES.has(measure) ? null : stopValue(s.stopId);
    return { stopId: s.stopId, name: nameCase(s.name, 'liveStop'), lonLat: s.lonLat as [number, number], value, step: mapStep(measure, value), n: s.n };
  });
  if (SPEED_FILE_MEASURES.has(measure)) return { directionId, segments: speed ? speedSegments(speed, directionId, band, measure === 'stuck' ? 'stuck' : 'speed') : [], stops };
  const segments: MapSegment[] = [];
  for (const [from, to] of stopPairs(v3, directionId, mainOrder)) {
    const a = byId.get(from), b = byId.get(to);
    if (!a?.lonLat || !b?.lonLat) continue;
    const value = segmentValue(from, to);
    segments.push({ label: stretchLabel(nameCase(a.name, 'liveStop'), nameCase(b.name, 'liveStop')), fromStopId: from, toStopId: to, coordinates: lines.get(key(from, to)) ?? [a.lonLat as [number, number], b.lonLat as [number, number]], value, step: mapStep(measure, value) });
  }
  return { directionId, segments, stops };
}

/**
 * CIV-4074: one direction's Speed stretches as map segments, each its average km/h for the time of day. A stretch with no
 * figure there (too short, too few weekdays or trips, or too few in this part of the day) has no step and draws dashed.
 */
export function speedSegments(file: SpeedFile, directionId: number, band: DashboardBand, measure: 'speed' | 'stuck' = 'speed'): MapSegment[] {
  const out: MapSegment[] = [];
  // CIV-4234 (Ryan, 2026-12-07: "grey out line-end stretches on Studio's Speed map too"): a stretch at a line end shows
  // the no-figure colour on the Speed map, by the slowest-stretches list's own line-end rule.
  const ends = measure === 'speed' ? lineEndStops(file.stretches) : null;
  for (const s of file.stretches) {
    if (s.directionId !== directionId || s.coordinates.length < 2) continue;
    // CIV-4074 Stuck: the minutes per trip stood still there (null where the file has no stuck figure for that part of the day).
    const value = s.notMeasured || band === 'all' || (ends && touchesLineEnd(s, ends)) ? null : measure === 'stuck' ? s.stuck?.[band]?.minPerTrip ?? null : s.kmh[band] ?? null;
    out.push({ label: stretchLabel(nameCase(s.fromName, 'liveStop'), nameCase(s.toName, 'liveStop')), fromStopId: s.fromStopId, toStopId: s.toStopId, coordinates: s.coordinates, value, step: mapStep(measure, value) });
  }
  return out;
}
