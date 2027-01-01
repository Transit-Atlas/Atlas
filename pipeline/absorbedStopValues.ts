import { type HeadwayByPeriod, type PeriodKey } from '../shared/config.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { AbsorbedPatterns } from './featureDedupe.js';
import type { computeRowStopValues } from './rowStopValues.js';
import { type EndingArrivals, withoutEndings } from './endingArrivals.js';
import { leavingStopValues } from './stopDataPublish.js';
import type { StopLeavingValues } from '../shared/stopLeavingValues.js';

import type { UnevenStops } from '../shared/unevenStops.js';
import { longestWaitFilled, nightBuses, unevenPeriods, withLeavingHours, type SameSignBuses } from './unevenStops.js';
/** The row's own buses at each stop only its absorbed patterns serve (CIV-7626), and the card's figures there without the ones that end (CIV-7591). */
export interface AbsorbedStops { branchStops: Map<string, number[][]>; leavingValues?: Record<string, StopLeavingValues> | null }

/** CIV-3943: what a row's absorbed-stop values read (moved from process-core so it stays under its size cap). */
export interface AbsorbedStopContext {
  feature: GeoJsonFeature;
  day: string;
  shortName: string;
  isMapless: boolean;
  absorbedShapesOf: Map<GeoJsonFeature, AbsorbedPatterns>;
  featureShapeId: Map<GeoJsonFeature, string>;
  stopDepsByShapeRoute: Map<string, Map<string, number[]>>;
  departuresOf: WeakMap<Map<string, number[]>, Map<string, number[]>>;
  /** The row's own destination's buses at each stop, as its drawn stops are counted. */
  headsignMap?: Map<string, number[]> | null;
  /** The stops each of those lists leaves from, a trip's arrival at its own last stop left out (#2271). */
  leavesFromOf: WeakMap<Map<string, number[]>, Set<string>>;
  endingsOf: WeakMap<Map<string, number[]>, EndingArrivals>;
  childToParent: Map<string, string>;
  ownCoverageStopsOf: Map<GeoJsonFeature, string[]>;
  /** CIV-4215: the stops each row gained from short-turn patterns only (dropShortTurnStopsOthersServe reads it). */
  shortTurnStopsOf: Map<GeoJsonFeature, Set<string>>;
  computeStopValues: ReturnType<typeof computeRowStopValues>['computeStopValues'];
  /** CIV-7566: every bus the row's line stands for at a stop, given its own there (createSameSignDepartures). */
  sameSignAt?: (stopId: string, own: readonly number[]) => SameSignBuses;
}

/**
 * CIV-3943: the stops only the slot's absorbed patterns serve (not a station already on the drawn shape) get stop values
 * from those patterns' own departures: TTC 305 weekday draws shp-305-01, and shp-305-03's 10 trips on to Broadview at
 * Langley (1759) gave that stop no 305 row. Only the stop value fields: the drawn stop list (stopOrder), which the trip
 * counts, piece names and corridors read, and every row figure stay on the drawn shape.
 * Returns the row's own buses leaving each stop it gave a value (CIV-7626), as two lists: its destination's, and its patterns' own, whose
 * typical weekday or sign can differ (TransLink 640 to Scott Rd at 4967). Both are empty where every bus ends there.
 * CIV-7591: and the stop card's figures at those stops without the buses that end there (Winnipeg F6 to South St. Vital at 50827:
 * every bus ends there, and the card said "every 12 min").
 */
export function makeAbsorbedStopValues(ctx: AbsorbedStopContext) {
  const {
    feature, day, shortName, isMapless, absorbedShapesOf, featureShapeId, stopDepsByShapeRoute, departuresOf, leavesFromOf, endingsOf, childToParent,
    ownCoverageStopsOf, shortTurnStopsOf, computeStopValues, headsignMap,
  } = ctx;
  const signTwin = headsignMap ? departuresOf.get(headsignMap) : undefined;
  return (drawnStations: ReadonlySet<string>): AbsorbedStops => {
    const added = new Map<string, number[][]>();
    const ownLeaving = new Map<string, number[]>();
    const count = (stopId: string, twin: Map<string, number[]> | undefined, times: readonly number[]) => {
      if (!twin || leavesFromOf.get(twin)?.has(stopId)) ownLeaving.set(stopId, [...(ownLeaving.get(stopId) ?? []), ...times]);
    };
    const absorbed = isMapless ? undefined : absorbedShapesOf.get(feature);
    if (!absorbed?.shapes.length) return { branchStops: added };
    // A pattern's trips signed for the row's own destination only (the headsigns its slot took it under): another
    // row's trips that run the same shape go elsewhere and are not this row's buses (CIV-918; Brampton 15's
    // "BRAMALEA/INSPIRE" trips on a shape "BRAMALEA NORTH" absorbs). A pattern with no headsign reads the whole shape.
    const listsOf = (shapeId: string, headsigns: readonly string[]) => headsigns.length === 0
      ? [stopDepsByShapeRoute.get(`${shapeId}::${day}::${shortName}`)]
      : headsigns.map(headsign => stopDepsByShapeRoute.get(`${shapeId}::${day}::${shortName}::${headsign}`));
    const departures = new Map<string, number[]>(), leaving = new Map<string, number[]>();
    const addLeaving = (twin: Map<string, number[]> | undefined, stopId: string, times: readonly number[]) =>
      leaving.set(stopId, [...(leaving.get(stopId) ?? []), ...withoutEndings(times, twin && endingsOf.get(twin)?.get(stopId), times)]);
    // CIV-4215: rated patterns first; a short-turn pattern's trips then count only at stops no rated pattern serves, so a
    // stop that already read the rated patterns keeps exactly that value (only stops with no value gain one).
    const ratedStops = new Set<string>();
    for (const pass of [false, true]) {
      for (const { shapeId, headsigns, shortTurn } of absorbed.shapes) {
        if ((shortTurn === true) !== pass) continue;
        for (const map of listsOf(shapeId, headsigns)) {
          if (!map) continue;
          const twin = departuresOf.get(map);
          for (const [stopId, times] of map) {
            if (drawnStations.has(childToParent.get(stopId) ?? stopId)) continue;
            if (pass && ratedStops.has(stopId)) continue;
            const boards = twin ? twin.get(stopId) ?? [] : times;
            departures.set(stopId, [...(departures.get(stopId) ?? []), ...boards]);
            count(stopId, twin, boards);
            addLeaving(twin, stopId, boards);
          }
        }
      }
      if (!pass) for (const stopId of departures.keys()) ratedStops.add(stopId);
    }
    if (departures.size === 0) return { branchStops: added };
    // The drawn pattern's own trips at those stops count too: a stop it serves but that isn't in its drawn station set
    // (off the drawn line) read only the absorbed patterns' trips, an undercount where both serve it (IndyGo 10).
    const drawnShape = featureShapeId.get(feature);
    for (const drawnMap of drawnShape ? listsOf(drawnShape, absorbed.drawnHeadsigns) : []) {
      if (!drawnMap) continue;
      const twin = departuresOf.get(drawnMap);
      for (const stopId of departures.keys()) {
        const own = twin ? twin.get(stopId) : drawnMap.get(stopId);
        if (!own?.length) continue;
        departures.set(stopId, [...departures.get(stopId)!, ...own]);
        count(stopId, twin, own);
        addLeaving(twin, stopId, own);
      }
    }
    for (const [stopId, times] of departures) departures.set(stopId, [...times].sort((a, b) => a - b));
    const values = computeStopValues(departures, departures, null);
    const stopHw = { ...(feature.properties.stopHeadways as Record<string, number> | undefined) };
    const periodHw = { ...(feature.properties.stopPeriodHeadways as Record<string, Partial<Record<PeriodKey, number>>> | undefined) };
    const coverageHw = { ...(feature.properties.stopPeriodCoverageHeadways as Record<string, HeadwayByPeriod> | undefined) };
    for (const stopId of [...departures.keys()].sort()) {
      // A stop the row already gives a value (a remapped platform of a drawn station, CIV-226) keeps its own.
      if ((departures.get(stopId)?.length ?? 0) === 0 || stopId in stopHw || stopId in coverageHw) continue;
      if (values.allStopHw[stopId] != null) stopHw[stopId] = values.allStopHw[stopId];
      const periods = values.allStopPeriodHw[stopId];
      if (periods && Object.keys(periods).length > 0) periodHw[stopId] = periods;
      coverageHw[stopId] = values.allStopPeriodCoverageHw[stopId];
      if (!ratedStops.has(stopId)) shortTurnStopsOf.set(feature, (shortTurnStopsOf.get(feature) ?? new Set<string>()).add(stopId));
      added.set(stopId, [signTwin && leavesFromOf.get(signTwin)?.has(stopId) ? signTwin.get(stopId) ?? [] : [], ownLeaving.get(stopId) ?? []]);
    }
    if (added.size === 0) return { branchStops: added };
    ownCoverageStopsOf.set(feature, Object.keys((feature.properties.stopPeriodCoverageHeadways as Record<string, unknown> | undefined) ?? {}));
    // A night-only line publishes no all-day stop values (CIV-3920): it gets none here either unless it absorbed one.
    if (Object.keys(stopHw).length > 0 || feature.properties.stopHeadways !== undefined) feature.properties.stopHeadways = stopHw;
    if (Object.keys(periodHw).length > 0) feature.properties.stopPeriodHeadways = periodHw;
    feature.properties.stopPeriodCoverageHeadways = coverageHw;
    const ended = [...added.keys()].filter(id => leaving.get(id)!.length < departures.get(id)!.length);
    // CIV-7566: the number here comes from these buses, not the row's own (Brampton 1 to Queen East at 7520, all signed 1A). Only those people can board count.
    const markUneven = (left: Record<string, StopLeavingValues> | null | undefined) => {
      const uneven = { ...(feature.properties.stopUneven as UnevenStops | undefined) };
      for (const stopId of added.keys()) {
        const own = [...leaving.get(stopId)!].sort((a, b) => a - b), numbers = [values.allStopPeriodHw[stopId], left?.[stopId]?.periods];
        const [every, endingHere, otherSigns, afterMidnight = [], , othersAfterMidnight, secondCalls = []] = ctx.sameSignAt?.(stopId, own) ?? [];
        const found = unevenPeriods(own, numbers, every, endingHere, otherSigns, afterMidnight, othersAfterMidnight), filled = longestWaitFilled(found, [...(nightBuses(own, afterMidnight) ?? own), ...(nightBuses(every ?? [], afterMidnight) ?? [])], secondCalls);
        const marks = Object.entries(found).filter(([pk]) => !filled.includes(pk as PeriodKey) && numbers.some(n => n?.[pk as PeriodKey] != null));
        if (marks.length > 0) uneven[stopId] = { own: withLeavingHours(Object.fromEntries(marks), nightBuses(own, afterMidnight) ?? own, nightBuses(every ?? [], afterMidnight) ?? every) };
      }
      if (Object.keys(uneven).length > 0) feature.properties.stopUneven = uneven;
    };
    if (ended.length === 0) { markUneven(null); return { branchStops: added }; }
    const left = new Map(ended.map(id => [id, leaving.get(id)!.sort((a, b) => a - b)])), without = computeStopValues(left, left, null);
    const figures = (v: typeof values) => ({ stopHw: v.allStopHw, periodHw: v.allStopPeriodHw, rangeLows: {}, coverage: v.allStopPeriodCoverageHw });
    const out = leavingStopValues(ended, departures, id => left.get(id), { with: figures(values), without: figures(without) });
    // These stops have no count of the row's own buses, so only the parts of the day when some end there gain one.
    for (const v of Object.values(out ?? {})) for (const field of [v.trips, v.own ?? {}]) for (const pk of Object.keys(field) as PeriodKey[]) if (!v.edges?.[pk]) delete field[pk];
    markUneven(out);
    return { branchStops: added, leavingValues: out };
  };
}

/**
 * CIV-4215: a stop a row gained from short-turn trips only keeps that value only where no other row of the same route
 * and day already has a value there (from its own line or its rated patterns). Where one does, the stop card already lists
 * the route there, and the short-turn value would change what it shows (GO 21 Saturday at Square One read every 30 for
 * the timetable's every 34; Freedom L-SAT's loop read one direction's 2 trips for the 5 riders board). Runs after the
 * row pass, before anything reads the stop keys.
 */
export function dropShortTurnStopsOthersServe(features: readonly GeoJsonFeature[], shortTurnStopsOf: Map<GeoJsonFeature, Set<string>>): void {
  if (shortTurnStopsOf.size === 0) return;
  const valued = new Map<string, Set<GeoJsonFeature>>();
  for (const feature of features) {
    const p = feature.properties;
    const own = shortTurnStopsOf.get(feature);
    // A stop where the row's buses only arrive (its end stop) gives riders no departure there, so it doesn't count.
    const arriveOnly = new Set((p.dropOffOnlyStops as string[] | undefined) ?? []);
    const key = `${p.routeShortName ?? p.routeId}::${p.day}`;
    for (const field of ['stopHeadways', 'stopPeriodCoverageHeadways'] as const) {
      for (const stopId of Object.keys((p[field] as Record<string, unknown> | undefined) ?? {})) {
        if (own?.has(stopId) || arriveOnly.has(stopId)) continue;
        const k = `${key}::${stopId}`;
        valued.set(k, (valued.get(k) ?? new Set<GeoJsonFeature>()).add(feature));
      }
    }
  }
  for (const [feature, stops] of shortTurnStopsOf) {
    const p = feature.properties;
    const key = `${p.routeShortName ?? p.routeId}::${p.day}`;
    for (const stopId of stops) {
      if (!valued.get(`${key}::${stopId}`)?.size) continue;
      for (const field of ['stopHeadways', 'stopPeriodHeadways', 'stopPeriodCoverageHeadways', 'stopBranchDepartures', 'stopLeavingValues', 'stopUneven'] as const) {
        const map = p[field] as Record<string, unknown> | undefined;
        if (map && stopId in map) delete map[stopId];
      }
    }
  }
}
