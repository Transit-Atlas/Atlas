/**
 * Publishing a drawn line's stop data (CIV-4116, split out of process-core.ts): the stop list, stop order, stop period values,
 * piece readings and per-stop grades a feature carries. Moved verbatim; the context holds what the code read as closure values.
 */
import { branchEndOverride, type BranchEndOverride } from './branchEnds.js';
import { projectStopsOntoShape } from './geometry.js';
import { stopReading } from './drawnStops.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { pieceReadingOverlay, readFeaturePieces } from './pieces.js';
import type { buildPooledStopMap, StopSharers } from './stopPools.js';
import { PERIOD_KEYS, type PeriodKey } from '../shared/config.js';
import { departuresByPeriod } from '../shared/ownDepartures.js';
import { computePeriodHeadways } from './headway/periods.js';

type PeriodHw = Record<string, Partial<Record<PeriodKey, number>>>;
type PublishedValues = {
  allStopHw: Record<string, number>;
  allStopPeriodHw: PeriodHw;
  worstWaitPeriodHw: PeriodHw;
  rangePeriodHw: Record<string, Partial<Record<PeriodKey, [number, number]>>>;
};
type StopPoint = { stopId: string; t: number; dev2: number };

/** What the night-only test reads (CIV-3920); runsNightOnly is passed in so this file never imports process-core. */
export interface NightOnlyLineContext {
  allStopHw: Record<string, number>;
  stopMap: Map<string, number[]>;
  runsNightOnly: (stopTimes: Iterable<readonly number[]>) => boolean;
}

/** What publishStopData reads, taken at the call (the closure read live values). */
export interface StopDataPublishContext {
  feature: GeoJsonFeature;
  isMapless: boolean;
  maplessStopProjection: StopPoint[];
  stopListHw: Record<string, unknown>;
  /** CIV-5285: every stop's values by part of the day, so a list can start at a stop with no all-day value. */
  allStopPeriodHw?: PeriodHw;
  stopsById: Map<string, { lat: number; lon: number }>;
  shapePts: [number, number][];
  MAX_STOP_DEV2: number;
  options: { branchEnds?: readonly BranchEndOverride[] } | undefined;
  /** #2121: the row's own trips' times at each stop (every agency). */
  headsignMap?: Map<string, number[]> | null;
  allStopHw: Record<string, number>;
  nightOnlyLine: boolean;
  departureValues: PublishedValues;
  /** CIV-4659: the same values with the row's lone trips counted at the stops they serve; only the stop card's own fields read them. */
  loneDepartureValues?: PublishedValues;
  /** CIV-5410: the row's lone trips by stop (loneTripStops.ts), minutes of day. */
  loneDepartures?: Record<string, number[]>;
  /** #2271 (CIV-4429): stops where the row's trips only arrive (rowStopValues.ts): no published stop value. */
  arrivalOnlyStops: ReadonlySet<string>;
  rushPeriodOverlay: Map<string, Partial<Record<PeriodKey, number>>>;
  siblingRushOverlay: Map<string, Partial<Record<PeriodKey, number>>>;
  pieceReading: boolean;
  departurePooled: ReturnType<typeof buildPooledStopMap> | null;
  ownMember: string | null;
  childToParent: Map<string, string>;
  stopSharersFor: (poolKey: string) => ReadonlyMap<string, StopSharers>;
  poolKey: string;
  departureMetricMap: Map<string, number[]>;
  stopDepsBySharedMember: Map<string, Map<string, number[]>>;
  drawnPatternStops: () => Array<{ stopId: string; t: number }>;
  stopGrade: (stopId: string) => string | null;
  /** #2109 (CIV-3852): the departures that go to this row's destination, per stop and period (stopDeparturesToward.ts). */
  stopDeparturesToward: (stopIds: readonly string[], published: PeriodHw) => PeriodHw | null;
  readStop: (stopId: string) => ReturnType<typeof stopReading>;
  /** CIV-3943: adds stop values at the stops only the row's absorbed patterns serve; takes the drawn stations, returns its buses leaving each. */
  absorbedStopValues: (drawnStations: ReadonlySet<string>) => ReadonlyMap<string, ReadonlyArray<readonly number[]>>;
  /** Receives the drawn stops' every-gap grades (CIV-152) once built. */
  setPublishedStopTiers: (stopTiers: Record<string, string>) => void;
}

export function nightOnlyLine({ allStopHw, stopMap, runsNightOnly }: NightOnlyLineContext): boolean {
  return Object.keys(allStopHw).length === 0 && runsNightOnly(stopMap.values());
}

export function stopListHw(nightOnly: boolean, allStopPeriodHw: PeriodHw, allStopHw: Record<string, number>): Record<string, unknown> {
  return nightOnly ? allStopPeriodHw : allStopHw;
}

/**
 * CIV-5410: the row's lone trips its own times at a stop already hold. They do where the trip carries the row's headsign, and
 * don't where it was filed on the row for want of one (RIPTA: 436 of 654 stop rows with the count right today, 162 over).
 */
export function loneInOwnTimes(lone: Record<string, number[]> | undefined, stopIds: readonly string[], ownTimes: ReadonlyMap<string, readonly number[]>): Record<string, number[]> | null {
  if (!lone) return null;
  const out: Record<string, number[]> = {};
  for (const stopId of stopIds) {
    const own = new Set(ownTimes.get(stopId));
    const held = (lone[stopId] ?? []).filter(mins => own.has(mins));
    if (held.length > 0) out[stopId] = held;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** CIV-7626: the buses in each part of the day, each from the list with the most in it; a part with none is left out. */
function mostByPeriod(lists: ReadonlyArray<readonly number[]>): Partial<Record<PeriodKey, number>> {
  const counts = lists.map(list => departuresByPeriod([...new Set(list)], PERIOD_KEYS));
  return Object.fromEntries(PERIOD_KEYS.map(pk => [pk, Math.max(0, ...counts.map(c => c[pk] ?? 0))] as const).filter(([, n]) => n > 0));
}

export function publishStopData(ctx: StopDataPublishContext): { onShape: StopPoint[]; stopHeadways: Record<string, number> } | null {
  const {
    feature, isMapless, maplessStopProjection, stopListHw, stopsById, shapePts, MAX_STOP_DEV2, options, allStopHw, nightOnlyLine,
    departureValues, loneDepartureValues = departureValues, arrivalOnlyStops, rushPeriodOverlay, siblingRushOverlay, pieceReading, departurePooled, ownMember, childToParent, stopSharersFor,
    poolKey, departureMetricMap, stopDepsBySharedMember, drawnPatternStops, stopGrade, readStop, absorbedStopValues, headsignMap,
  } = ctx;
  // Step 2: project all stops onto this feature's specific shape, then filter to stops
  // within MAX_STOP_DEV_DEG of the shape (excludes stops from other headsign branches).
  const allProjected = isMapless
    ? maplessStopProjection.filter(p => stopListHw[p.stopId] != null)
    : projectStopsOntoShape(Object.keys(stopListHw), stopsById, shapePts);
  const listed = isMapless ? allProjected : allProjected.filter(p => p.dev2 <= MAX_STOP_DEV2);
  // CIV-5285 (Atlas-Internal#1644): stops before the list's first stop along the drawn line that have a value in some part of
  // the day but no all-day one start the list, so a row never reads as starting partway along the line it is drawn on (GO
  // Barrie southbound, weekday: the 5 stops north of Aurora run 2 midday trains and no PM peak, and the row read "from Aurora
  // GO" though drawn from Allandale Waterfront). Only the start: the row's last stop, its values and its grades are unchanged.
  const first = listed.length ? Math.min(...listed.map(p => p.t)) : null;
  const before = !isMapless && !nightOnlyLine && first != null && ctx.allStopPeriodHw
    ? projectStopsOntoShape(Object.keys(ctx.allStopPeriodHw).filter(id => stopListHw[id] == null && Object.values(ctx.allStopPeriodHw![id] ?? {}).some(v => typeof v === 'number')), stopsById, shapePts)
      .filter(p => p.dev2 <= MAX_STOP_DEV2 && p.t < first)
    : [];
  const onShape = before.length ? [...before, ...listed].sort((x, y) => x.t - y.t) : listed;

  if (onShape.length > 1) {
    feature.properties.stopOrder = onShape.map(p => p.stopId);
    // #1719: an agency's hand-checked end where the stop list stops short (TTC 501 toward Long Branch); the drawn stops don't change.
    const ownEnd = branchEndOverride(options?.branchEnds, feature.properties, feature.properties.stopOrder as string[]);
    if (ownEnd) feature.properties.endStopId = ownEnd;
    // CIV-5684 (Atlas-Internal#1774): where the line runs on past its last stop with an all-day value to stops that have a
    // value only in some parts of the day, the row's end is the last of those (RTL 98 Parent's list stopped at 5042, 62%
    // along, as the 14:40 trip reaches the stops past it after 3 PM). Only the end the row names (endStopId, as #1719's
    // hand-checked ends): the list and every reading stay on the stops with an all-day value, so no figure moves there.
    else if (!isMapless && !nightOnlyLine && ctx.allStopPeriodHw && listed.length) {
      const last = Math.max(...listed.map(p => p.t));
      const past = projectStopsOntoShape(Object.keys(ctx.allStopPeriodHw).filter(id => stopListHw[id] == null && Object.values(ctx.allStopPeriodHw![id] ?? {}).some(v => typeof v === 'number')), stopsById, shapePts)
        .filter(p => p.dev2 <= MAX_STOP_DEV2 && p.t > last)
        .sort((x, y) => y.t - x.t)[0];
      if (past) feature.properties.endStopId = past.stopId;
    }
    feature.properties.stopPositions = onShape.map(p => Math.round(p.t * 10000) / 10000);
  }

  // Step 3: build stopHeadways from on-shape stops only.
  const stopHeadways: Record<string, number> = {};
  for (const { stopId } of onShape) {
    if (allStopHw[stopId] != null) stopHeadways[stopId] = allStopHw[stopId];
  }
  // A night-only line with fewer than two stops on its shape has no stop list, so it publishes nothing more (Long Beach
  // 174's two early trips got only drop-off marks).
  if (Object.keys(stopHeadways).length === 0 && !(nightOnlyLine && onShape.length > 1)) return null;
  // CIV-1071: the published stop values read the departure twins; stopHeadways above (returned to
  // the route-level steps) reads the served lists.
  // CIV-4659: the stop card's own figures (stopHeadways, stopPeriodHeadways, range lows) read loneDepartureValues; the toward and
  // piece readings below read the lone-free stopPeriodHeadways, so no map overlay or route reading moves.
  const publishedFor = (values: PublishedValues) => {
    const stopHw: Record<string, number> = {};
    const periodHw: Record<string, Partial<Record<PeriodKey, number>>> = {};
    const rangeLows: Record<string, Partial<Record<PeriodKey, number>>> = {};
    for (const { stopId } of onShape) {
      if (values.allStopHw[stopId] != null) stopHw[stopId] = values.allStopHw[stopId];
      const overlay = rushPeriodOverlay.get(stopId) ?? siblingRushOverlay.get(stopId);
      // CIV-1072: a refused pooled period with no value of its own shows its worst wait.
      const worstWait = values.worstWaitPeriodHw[stopId];
      // #1667: a refused pooled period that fell back to the own value reads the merged list's longest
      // gap, with its typical wait as the low end, unless a rush overlay already gives it a value.
      const ranges = values.rangePeriodHw[stopId];
      const rangeTop = ranges && Object.fromEntries(Object.entries(ranges).filter(([pk]) => overlay?.[pk as PeriodKey] == null).map(([pk, [, hi]]) => [pk, hi]));
      const periods = overlay || worstWait || rangeTop ? { ...worstWait, ...values.allStopPeriodHw[stopId], ...rangeTop, ...overlay } : values.allStopPeriodHw[stopId];
      if (periods && Object.keys(periods).length > 0) periodHw[stopId] = periods;
      for (const [pk, [lo]] of Object.entries(ranges ?? {}) as [PeriodKey, [number, number]][]) {
        if (overlay?.[pk] == null) (rangeLows[stopId] ??= {})[pk] = lo;
      }
    }
    return { stopHw, periodHw, rangeLows };
  };
  const lonePublished = publishedFor(loneDepartureValues);
  const stopPeriodHeadways = loneDepartureValues === departureValues ? lonePublished.periodHw : publishedFor(departureValues).periodHw;
  // #2271 (CIV-4429): the drawn stops where the row's trips only arrive (their last stop), for the stop card and the MCP
  // only: they list no destination there. The map's values above and dropOffOnlyStops stay as they were, so the
  // overlay, headways and colours read the line as before.
  const arriveOnly = onShape.map(p => p.stopId).filter(stopId => arrivalOnlyStops.has(stopId));
  if (arriveOnly.length > 0) feature.properties.arriveOnlyStops = arriveOnly;
  if (!nightOnlyLine || Object.keys(lonePublished.stopHw).length > 0) feature.properties.stopHeadways = lonePublished.stopHw;

  // Per-stop period headways for on-shape stops — used by Corridors to show
  // frequency at the user's chosen TO stop, not just the route terminal.
  if (Object.keys(lonePublished.periodHw).length > 0) {
    feature.properties.stopPeriodHeadways = lonePublished.periodHw;
  }
  if (Object.keys(lonePublished.rangeLows).length > 0) feature.properties.stopPeriodRangeLows = lonePublished.rangeLows;
  const branchStops = absorbedStopValues(new Set(onShape.map(p => childToParent.get(p.stopId) ?? p.stopId)));
  if (branchStops.size > 0) feature.properties.stopBranchDepartures = Object.fromEntries([...branchStops].map(([stopId, lists]) => [stopId, mostByPeriod(lists)]));
  // #2109 (CIV-3852): the stop card's sole destination row reads the departures that go to its destination.
  const towardStops = ctx.stopDeparturesToward(onShape.map(p => p.stopId), stopPeriodHeadways);
  if (towardStops) feature.properties.stopPeriodDeparturesToward = towardStops;
  // #2121: the row's own trips (its headsign's) at each of its stops, counted and
  // read per period there, so a stop card's own-departures floor and row number count where the rider boards.
  if (headsignMap) {
    const counts: Record<string, Partial<Record<PeriodKey, number>>> = {};
    const ownHw: Record<string, Partial<Record<PeriodKey, number>>> = {};
    for (const { stopId } of onShape) {
      const times = [...new Set(headsignMap.get(stopId) ?? [])].sort((a, b) => a - b);
      if (times.length === 0) continue;
      counts[stopId] = departuresByPeriod(times, PERIOD_KEYS);
      const hw = Object.fromEntries(Object.entries(computePeriodHeadways(times)).filter(([pk, v]) => v != null && (PERIOD_KEYS as readonly string[]).includes(pk)));
      if (Object.keys(hw).length > 0) ownHw[stopId] = hw;
    }
    if (Object.keys(counts).length > 0) feature.properties.stopOwnDepartures = counts;
    const inOwn = loneInOwnTimes(ctx.loneDepartures, Object.keys(counts), headsignMap);
    if (inOwn) feature.properties.stopLoneInOwn = inOwn;
    if (Object.keys(ownHw).length > 0) feature.properties.stopOwnPeriodHeadways = ownHw;
  }
  // CIV-1959 B2 (ATLAS_PIECE_READING=1, off by default): each piece's one reading, for the map's stretch colour. A parallel
  // field: no stop's own published value above changes. Stops that break off, or already read the piece value, have no entry.
  if (pieceReading && departurePooled && ownMember) {
    const pieceCells = readFeaturePieces({
      order: onShape.map(p => p.stopId), station: id => childToParent.get(id) ?? id,
      sharersAt: stopSharersFor(poolKey).get(ownMember), pooledMap: departurePooled.map, pooledStops: departurePooled.pooledStops,
      own: departureMetricMap, memberDeps: key => stopDepsBySharedMember.get(`${poolKey}::${key}`),
    });
    const overlay = pieceReadingOverlay(pieceCells, stopPeriodHeadways);
    if (Object.keys(overlay).length > 0) feature.properties.piecePeriodHeadways = overlay;
  }
  if (!isMapless && drawnPatternStops().length > 1) {
    // CIV-152: each drawn stop's every-gap grade, the method the route tier uses, on the
    // stop's own (pooled) list, never better than its headway's tier. The client colours the
    // line section by section from these and the route tier is their worst (settleTier
    // below); a stop with no all-day reading (stopGrade, CIV-209) is left out, so a limited
    // tail or a valueless stop never grades the line (ttc 17 weekday Steeles via
    // Wintermute: a tail its own trips reach once at midday graded 30 on that departure).
    const stopTiers: Record<string, string> = {};
    ctx.setPublishedStopTiers(stopTiers);
    for (const { stopId } of drawnPatternStops()) {
      const grade = stopGrade(stopId);
      if (grade != null) stopTiers[stopId] = grade;
    }
    if (Object.keys(stopTiers).length > 0) feature.properties.stopTiers = stopTiers;
    // The drawn stops with no boardable stop time (#879): the client colours them from
    // their neighbours instead of reading their missing grade as limited service.
    const dropOffOnlyDrawn = drawnPatternStops().map(p => p.stopId).filter(stopId => !readStop(stopId).boards);
    if (dropOffOnlyDrawn.length > 0) feature.properties.dropOffOnlyStops = dropOffOnlyDrawn;
  }
  return Object.keys(stopHeadways).length > 0 ? { onShape, stopHeadways } : null;
}
