/**
 * CIV-6170: the one small file the gaps-now reader opens for an agency and part of the day (`<slug>-gapsnow-<period>.json`),
 * in place of every route's own analysis file (about 1.5 MB each, 220 of them for the TTC, which the live reader can't hold).
 *
 * It keeps only what routeGapsNow (shared/liveGapsNow.ts) reads for "min apart now" and the line colours:
 * - each stop pair's line, direction, trips (which path is the main line) and typical run time in that part of the day
 *   (how many vehicles should be out);
 * - each stop's timetable gap in that part of the day;
 * - the trip numbers of each direction (the TTC's positions say no direction, so a vehicle's trip is the only way to tell).
 * Unpacking gives the same shape the calculation already takes, so the figures come from the one calculation, unchanged.
 */
import type { SegmentBand, SegmentDelayData, SegmentDelaySegment } from './liveSegmentData.js';
import { liveBandFor } from './liveCore.js';
import { packLine, unpackLine } from './packedLine.js';
import { LIVE_PERIOD_KEYS, type LivePeriodKey } from './rules/periods.js';

type Analysis = SegmentDelayData & { tripDirections?: Record<string, string[]>; directionLabels?: Record<string, string> };

/** [from stop, to stop, direction, trips, typical run time in seconds, line]: stops are numbers within the route. */
type PackedSegment = [number, number, number, number, number, string];
/** One route: its stop pairs, its timetable gaps ([stop, direction, seconds]), each direction's trips, and whether the figures are the whole day's. */
export interface PackedRoute { s: PackedSegment[]; h: Array<[number, number, number]>; t: Record<string, string>; d: number[]; all?: 1 }
/** The file: each route by the key the agency summary gives it. */
export interface LiveGapsFile { v: 1; routes: Record<string, PackedRoute> }

export const liveGapsFileName = (slug: string, period: LivePeriodKey): string => `${slug}-gapsnow-${period}.json`;
export const LIVE_GAPS_FILE_PERIODS = LIVE_PERIOD_KEYS;

/**
 * Trip numbers, sorted, each as its step from the one before, the digits they all end in said once ("020|..."); a feed whose
 * trips aren't plain numbers keeps them as text ("=a,b").
 */
function packTrips(ids: readonly string[]): string {
  const plain = ids.every(id => /^[1-9]\d{0,14}$/.test(id));
  if (!plain || !ids.length) return `=${ids.join(',')}`;
  let end = 0;
  while (end < Math.min(...ids.map(i => i.length)) - 1 && ids.every(id => id.at(-1 - end) === ids[0].at(-1 - end))) end++;
  const heads = ids.map(id => Number(end ? id.slice(0, -end) : id)).sort((a, b) => a - b);
  let last = 0;
  return `${end ? ids[0].slice(-end) : ''}|${heads.map(n => { const step = n - last; last = n; return step.toString(36); }).join(',')}`;
}
function unpackTrips(text: string): string[] {
  if (text.startsWith('=')) return text.length > 1 ? text.slice(1).split(',') : [];
  const [end, steps] = text.split('|');
  let n = 0;
  return steps.split(',').map(step => { n += parseInt(step, 36); return `${n}${end}`; });
}

/** A route's part of the file for one part of the day. */
export function packRouteGaps(a: Analysis, period: LivePeriodKey): PackedRoute {
  const band: SegmentBand = liveBandFor(a, period) ?? 'all';
  const ids = new Map<string, number>();
  const id = (stop: string) => ids.get(stop) ?? ids.set(stop, ids.size).get(stop)!;
  return {
    s: a.segments.map(s => [id(s.fromStopId), id(s.toStopId), s.directionId, s.bands.all?.trips ?? 0, (s.bands[band] ?? s.bands.all)?.actualMedianSec ?? -1, packLine(s.coordinates)]),
    h: (a.headways ?? []).flatMap((h): Array<[number, number, number]> => {
      const gap = (h.bands[band] ?? h.bands.all)?.scheduledMedianGapSec;
      return gap == null ? [] : [[id(h.stopId), h.directionId, gap]];
    }),
    t: Object.fromEntries(Object.entries(a.tripDirections ?? {}).map(([d, trips]) => [d, packTrips(trips)])),
    d: Object.keys(a.directionLabels ?? {}).map(Number),
    ...(band === 'all' ? { all: 1 as const } : {}),
  };
}

/** The route as the gaps calculation takes it. */
export function unpackRouteGaps(p: PackedRoute, period: LivePeriodKey): Analysis {
  const band: SegmentBand = p.all ? 'all' : period;
  const segments = p.s.map(([from, to, directionId, trips, sec, line]) => ({
    fromStopId: String(from), toStopId: String(to), fromName: '', toName: '', directionId, coordinates: unpackLine(line),
    bands: { all: { trips, actualMedianSec: sec }, ...(sec < 0 || band === 'all' ? {} : { [band]: { trips, actualMedianSec: sec } }) },
  })) as unknown as SegmentDelaySegment[];
  return {
    agency: '', route: '', generatedAt: '', dates: [], observations: 0, segments,
    headways: p.h.map(([stop, directionId, gap]) => ({ stopId: String(stop), stopName: '', directionId, coordinates: [], bands: { [band]: { scheduledMedianGapSec: gap } } })) as unknown as SegmentDelayData['headways'],
    tripDirections: Object.fromEntries(Object.entries(p.t).map(([d, trips]) => [d, unpackTrips(trips)])),
    directionLabels: Object.fromEntries(p.d.map(d => [d, ''])),
  };
}

/** The whole agency's file for one part of the day. */
export function liveGapsFile(routes: ReadonlyMap<string, Analysis>, period: LivePeriodKey): LiveGapsFile {
  return { v: 1, routes: Object.fromEntries([...routes].map(([route, a]) => [route, packRouteGaps(a, period)])) };
}
