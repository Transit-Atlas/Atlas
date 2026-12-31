/**
 * The row's stop values (Step 1 of processStopRow, CIV-4155): every stop's all-day, period and hour values,
 * the CIV-226 platform remap, the CIV-1071 departure values, the #690 own-pattern stop values, the CIV-850 and
 * CIV-1389 rush overlays and the coverage stops. Moved out of process-core.ts with no change to any value.
 */
import { PERIOD_MINUTES as PERIODS, SPARKLINE_HOURS, type PeriodKey, type HeadwayByPeriod, type HeadwayByPeriodMaxGap, type HeadwayByPeriodSustained } from '../shared/config.js';
import { PERIOD_KEYS } from '../shared/rules/periods.js';
import { MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';
import { computeHourFigures, computePeriodMaxGaps, computePeriodSustained, forCrossMidnightWindow, HEADLINE_WINDOWS, headlineWindowValue, isSparseOvernightWindow, medianHeadwayInWindow, periodHeadwayInWindow, sustainedMedianHeadwayInWindow, computePeriodCoverageHeadways, periodMedianHeadway } from './headway-utils.js';
import { buildPooledStopMap, pooledHeadwayInWindow, pooledReadingInWindow } from './stopPools.js';
import { platformsAsStation, remapWith } from './platformAsStation.js';
import { pieceReadingFromEnv } from './pieces.js';
import { projectStopsOntoShape } from './geometry.js';
import { isThinPool } from './stopEligibility.js';
import { runsThroughPeriod } from './stretchPeriods.js';
import type { PeriodValue } from './routeGrading.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { HeadwayByHour } from './process-core.js';
import type { StopDepIndex } from './stopDepartureIndex.js';
import type { createSharedPools } from './sharedPools.js';
import type { chooseStopMap } from './stopMapChoice.js';
import { withoutEndings } from './endingArrivals.js';
import { pooledBayValues, withBayPeriods } from './bayPooling.js';

type SharedPools = ReturnType<typeof createSharedPools>;
type StopMapChoice = ReturnType<typeof chooseStopMap>;
type PooledStopMap = ReturnType<typeof buildPooledStopMap>;

export interface RowStopContext {
  feature: GeoJsonFeature;
  shortName: string;
  dirId: string;
  day: string;
  gKey: string;
  poolKey: string;
  stopMap: Map<string, number[]>;
  featureHeadsign: ReturnType<StopDepIndex['featureMetricHeadsign']>;
  headsignMap: StopMapChoice['headsignMap'];
  featureShape: StopMapChoice['featureShape'];
  ownMetricStopMap: Map<string, number[]>;
  metricStopMap: Map<string, number[]>;
  pooled: PooledStopMap | null;
  stopMetricMap: Map<string, number[]>;
  poolFor: (map: Map<string, number[]>) => PooledStopMap | null;
  ownMember: ReturnType<SharedPools['sharedPatternKey']> | null;
  ownIsPattern: boolean;
  readOnlySharers: ReturnType<SharedPools['readOnlySharersFor']> | undefined;
  readOnlyOwnDeps: ReturnType<StopDepIndex['stopDepsByReadOnlyMember']['get']>;
  isMapless: boolean;
  maplessStopProjection: Array<{ stopId: string; t: number; dev2: number }>;
  shapePts: [number, number][];
  MAX_STOP_DEV2: number;
  stopsById: Map<string, { lat: number; lon: number }>;
  childToParent: Map<string, string>;
  rushHourOnlyFeatures: Set<GeoJsonFeature>;
  departuresOf: StopDepIndex['departuresOf'];
  leavesFromOf: StopDepIndex['leavesFromOf'];
  /** CIV-7591: the arrivals of trips ending at a stop, by departure twin. */
  endingsOf: StopDepIndex['endingsOf'];
  stopPatternsByKey: StopDepIndex['stopPatternsByKey'];
  stopDepsByGroup: StopDepIndex['stopDepsByGroup'];
  stopDepsBySharedMember: StopDepIndex['stopDepsBySharedMember'];
  stopDepsByRushMember: StopDepIndex['stopDepsByRushMember'];
  sharedPatternKey: SharedPools['sharedPatternKey'];
  readsRushPool: SharedPools['readsRushPool'];
  stopSharersFor: SharedPools['stopSharersFor'];
  rushPatternKeys: SharedPools['rushPatternKeys'];
  rushSharersFor: SharedPools['rushSharersFor'];
  readOnlyDepsOf: SharedPools['readOnlyDepsOf'];
  /** CIV-4659: the row's lone trips by stop (minutes of day, loneTripStops.ts); they join the published stop figures only. */
  loneDepartures?: Record<string, number[]>;
}

export type PublishedStopValues = {
  allStopHw: Record<string, number>;
  allStopPeriodHw: Record<string, Partial<Record<PeriodKey, number>>>;
  allStopPeriodCoverageHw: Record<string, HeadwayByPeriod>;
  worstWaitPeriodHw: Record<string, Partial<Record<PeriodKey, number>>>;
  rangePeriodHw: Record<string, Partial<Record<PeriodKey, [number, number]>>>;
};

const periodFigure = (v: PublishedStopValues, stopId: string, pk: PeriodKey): number | undefined =>
  v.allStopPeriodHw[stopId]?.[pk] ?? v.worstWaitPeriodHw[stopId]?.[pk] ?? v.rangePeriodHw[stopId]?.[pk]?.[1];

/**
 * CIV-4659 (manager: a stop that gains a real trip never loses its figure): where the stop's lone-free reading published a value and
 * the lone-augmented one publishes nothing (a lone trip far from a stop's other trips makes one gap dominate the all-day window, or tips
 * the evenness guard), the stop keeps its lone-free value there, per figure and per period.
 */
function keepWhatWasPublished(before: PublishedStopValues, after: PublishedStopValues, stopId: string): void {
  if (before.allStopHw[stopId] != null && after.allStopHw[stopId] == null) after.allStopHw[stopId] = before.allStopHw[stopId];
  for (const pk of PERIOD_KEYS) {
    if (periodFigure(before, stopId, pk) != null && periodFigure(after, stopId, pk) == null) {
      for (const key of ['allStopPeriodHw', 'worstWaitPeriodHw', 'rangePeriodHw'] as const) {
        const value = before[key][stopId]?.[pk];
        if (value === undefined) continue;
        const target = (after[key] as Record<string, Record<string, unknown>>);
        (target[stopId] ??= {})[pk] = value;
      }
    }
    const was = before.allStopPeriodCoverageHw[stopId]?.[pk];
    if (was != null && after.allStopPeriodCoverageHw[stopId]?.[pk] == null) {
      after.allStopPeriodCoverageHw[stopId] = { ...(after.allStopPeriodCoverageHw[stopId] ?? {}), [pk]: was } as HeadwayByPeriod;
    }
  }
}

/**
 * CIV-4659: the published stop values with the row's lone trips counted at the stops they serve, and (CIV-7591) without the trips that end there
 * where `leavingOnly` is given; a copy, so no route-level read changes.
 */
export function withLoneDepartures(
  values: PublishedStopValues,
  lone: Record<string, number[]> | undefined,
  departureMetricMap: Map<string, number[]>,
  departurePooled: PooledStopMap | null,
  computeStopValues: (stopMetricMap: Map<string, number[]>, metricStopMap: Map<string, number[]>, pooled: PooledStopMap | null) => PublishedStopValues,
  /** A stop's list without the trips that end there; undefined where none do. */
  leavingOnly: (stopId: string, list: readonly number[]) => number[] | undefined = () => undefined,
): PublishedStopValues {
  const served = departurePooled?.map ?? departureMetricMap;
  const leavingAt = new Map<string, number[]>();
  for (const [stopId, list] of served) {
    const leaving = leavingOnly(stopId, list);
    if (leaving && leaving.length < list.length) leavingAt.set(stopId, leaving);
  }
  const stops = [...new Set([...Object.keys(lone ?? {}).filter(stopId => served.has(stopId)), ...leavingAt.keys()])];
  if (stops.length === 0) return values;
  const out: PublishedStopValues = {
    allStopHw: { ...values.allStopHw }, allStopPeriodHw: { ...values.allStopPeriodHw }, allStopPeriodCoverageHw: { ...values.allStopPeriodCoverageHw },
    worstWaitPeriodHw: { ...values.worstWaitPeriodHw }, rangePeriodHw: { ...values.rangePeriodHw },
  };
  for (const stopId of stops) {
    const leaving = leavingAt.get(stopId);
    const ownServed = departureMetricMap.get(stopId) ?? [];
    const own = leaving ? leavingOnly(stopId, ownServed) ?? ownServed : ownServed;
    const merged = leaving ?? departurePooled?.map.get(stopId) ?? own;
    const isPooled = departurePooled?.pooledStops.has(stopId) === true;
    const alone = lone?.[stopId] ?? [];
    const read = computeStopValues(
      new Map([[stopId, [...merged, ...alone]]]),
      new Map([[stopId, isPooled ? [...own] : [...own, ...alone]]]),
      departurePooled,
    );
    for (const key of Object.keys(out) as (keyof PublishedStopValues)[]) {
      const target = out[key] as Record<string, unknown>;
      delete target[stopId];
      const value = (read[key] as Record<string, unknown>)[stopId];
      if (value !== undefined) target[stopId] = value;
    }
    // A figure that rested on trips ending at the stop goes with them; a lone trip never costs a stop its figure.
    if (!leaving) keepWhatWasPublished(values, out, stopId);
  }
  return out;
}

type StopValues = ReturnType<typeof readStopValues>;

/**
 * Stage 1 (Step 1): every stop's all-day, per-period and per-hour values on one stop map pair. Pure: reads nothing from the row.
 * Run once on the served lists (every value and structure below) and once on their departure twins (CIV-1071).
 */
export function readStopValues(stopMetricMap: Map<string, number[]>, metricStopMap: Map<string, number[]>, pooled: PooledStopMap | null) {
  const allStopHw: Record<string, number> = {};
  // The same all-day and midday values on the plain median. Step 4's branch decision reads
  // these, so the alternating-gap reading only ever raises a headline (#772).
  const allStopHwPlain: Record<string, number> = {};
  const allStopMiddayHwPlain: Record<string, number> = {};
  const allStopPeriodHw: Record<string, Partial<Record<PeriodKey, number>>> = {};
  // #897: a stop's overnight value withheld as a sparse window, by stop.
  const sparseOvernightStopHw: Record<string, number> = {};
  const allStopPeriodCoverageHw: Record<string, HeadwayByPeriod> = {};
  const allStopPeriodMaxGaps: Record<string, HeadwayByPeriodMaxGap> = {};
  const allStopPeriodSustained: Record<string, HeadwayByPeriodSustained> = {};
  const allStopHourHw: Record<string, HeadwayByHour> = {};
  // #771: pooled stops whose pooled reading published nothing and fell back to the drawn
  // pattern's own trips (all-day value, and per period). Other trips serve these stops, so the
  // fallback is not the stop's service and the worst-drawn-stop rule leaves it out.
  const ownFallbackHw = new Set<string>();
  const ownFallbackPeriodHw = new Map<string, Set<PeriodKey>>();
  // The fallback periods where the other patterns add under three departures in the window:
  // the pool adds nothing the pooled rule could read there, so the stop's service is the
  // merged list's plain wait and the worst-drawn-stop rule keeps it (TTC 29's Dufferin Gate
  // Loop pools one departure from a one-trip shape; the pooled rule refused the evening on
  // the own list's 26-minute gap, and the row's evening showed the trunk's 8 over a stop that
  // runs every 16, CIV-221). The floor reads the merged list, not the own list alone, so the
  // one or two pooled departures still count (TriMet 72 Saturday morning at N Anchor &
  // Channel: 3 own and 2 from a same-stop-list shape are every 33, not every 51). The stop's
  // published value and companions still follow the own list, as for any fallback.
  const thinPoolFallbackPeriodHw = new Map<string, Map<PeriodKey, PeriodValue>>();
  // CIV-1072 (Ryan, 2026-11-10): a pooled period the evenness guard refused, with no own
  // value to fall back on, shows its worst wait (the merged list's longest gap) instead of
  // nothing. Published in stopPeriodHeadways only: the route-level steps, stop order, grades
  // and the filter fields never read it, as #690 keeps every pooled value off the route.
  const worstWaitPeriodHw: Record<string, Partial<Record<PeriodKey, number>>> = {};
  // #1667 (Ryan, 2026-11-21, "1"): a pooled period the evenness guard refused that fell back to
  // the own pattern's value (MBTA 16 at Columbia Rd @ Seaver St, PM peak: every 27 from the minor
  // shape alone) shows a range instead: the merged list's typical wait to its longest gap (11-21).
  // Published as the stop's value (the longest gap) and a sparse low end; route values never read it.
  const rangePeriodHw: Record<string, Partial<Record<PeriodKey, [number, number]>>> = {};
  for (const [stopId, times] of stopMetricMap) {
    times.sort((a, b) => a - b);
    // Prefer midday (9–15h) then PM peak (15–19h) rather than a raw all-day window.
    // An all-day median is skewed by peak clusters: Halifax 330 inbound has 9 AM trips
    // in a 105-min window → all-day median gap = 10 min despite no off-peak service.
    // Midday ?? PM peak correctly returns null for AM-peak-only routes, preventing them
    // from appearing with a misleading green dot in the stop card.
    //
    // Falls back further to a raw all-day (6–22h) window only when NEITHER midday nor PM
    // peak found enough departures, rather than nulling the stop out entirely (issue #279).
    // That window uses sustainedMedianHeadwayInWindow, not the plain median, specifically so
    // it doesn't reintroduce the original Halifax 330 bug: a plain all-day median is still
    // robust to a single outlier trip, so a route with a tight AM-peak cluster plus one stray
    // afternoon trip (330 is a rush-hour-only commuter express, not real all-day service)
    // would median right back down to the misleading peak-cluster gap. Rejecting a
    // disproportionate single gap catches that case while still rescuing routes with real,
    // consistent service that simply falls outside 9h–19h (e.g. TTC 32, 5–15min gaps all day).
    // A pooled stop (#690) reads the merged list with the pooled rule (pooledHeadwayInWindow:
    // never better than the mean gap, even gaps only); where that publishes nothing the stop
    // keeps its own pattern's value, as before.
    const isPooled = pooled?.pooledStops.has(stopId) === true;
    const own = isPooled ? [...(metricStopMap.get(stopId) ?? [])].sort((a, b) => a - b) : times;
    let usedOwnFallback = false;
    const windowHw = (start: number, end: number, allDay = false): number | null => {
      usedOwnFallback = false;
      if (isPooled) {
        const v = pooledHeadwayInWindow(times, start, end, MIN_SCHEDULE_DEPARTURES, allDay, own);
        if (v != null) return v;
      }
      const v = allDay
        ? sustainedMedianHeadwayInWindow(own, start, end, MIN_SCHEDULE_DEPARTURES, undefined, true)
        : medianHeadwayInWindow(own, start, end, MIN_SCHEDULE_DEPARTURES, true);
      // The flag describes the window that produced the value: a later window read from the
      // pool clears it, and a window with no value from either list leaves no fallback.
      if (isPooled && v != null) usedOwnFallback = true;
      return v;
    };
    const hw = windowHw(HEADLINE_WINDOWS.midday.start, HEADLINE_WINDOWS.midday.end)   // midday 9–15h
            ?? windowHw(HEADLINE_WINDOWS.pmPeak.start, HEADLINE_WINDOWS.pmPeak.end)   // PM peak 15–19h
            ?? windowHw(HEADLINE_WINDOWS.allDay.start, HEADLINE_WINDOWS.allDay.end, true);   // last resort: raw all-day 6–22h
    if (hw != null) allStopHw[stopId] = hw;

    // The plain values feed the #772 branch decision, which compares the own pattern's stops
    // with a shared terminal: they read the own list at a pooled stop too (ttc 38 weekday: the
    // pooled terminal's plain 7 would have beaten the branch's 15).
    const hwPlain = headlineWindowValue(own);
    if (hwPlain != null) allStopHwPlain[stopId] = hwPlain;
    const middayPlain = periodMedianHeadway(own, 'midday', false);
    if (middayPlain != null) allStopMiddayHwPlain[stopId] = middayPlain;
    if (hw != null && usedOwnFallback) ownFallbackHw.add(stopId);
    const byPeriod: Partial<Record<PeriodKey, number>> = {};
    for (const [pk, { start, end }] of Object.entries(PERIODS) as [PeriodKey, { start: number; end: number }][]) {
      const pooledReading = isPooled ? pooledReadingInWindow(times, start, end, MIN_SCHEDULE_DEPARTURES, false, own) : null;
      const pooledPh = pooledReading?.value ?? null;
      const ph = isPooled
        ? (pooledPh ?? periodMedianHeadway(own, pk))
        : periodMedianHeadway(times, pk);
      if (isPooled && pooledPh == null && ph != null) {
        const set = ownFallbackPeriodHw.get(stopId) ?? new Set<PeriodKey>();
        set.add(pk);
        ownFallbackPeriodHw.set(stopId, set);
        if (isThinPool(forCrossMidnightWindow(times, end), forCrossMidnightWindow(own, end), start, end)) {
          const merged = periodMedianHeadway(times, pk);
          if (merged != null) {
            const thin = thinPoolFallbackPeriodHw.get(stopId) ?? new Map<PeriodKey, PeriodValue>();
            const sparse = pk === 'overnight' && isSparseOvernightWindow(times);
            thin.set(pk, { headway: merged, coverage: computePeriodCoverageHeadways(times)[pk] ?? null, maxGap: computePeriodMaxGaps(times)[pk] ?? null, sustained: computePeriodSustained(times)[pk], ...(sparse ? { sparse } : {}) });
            thinPoolFallbackPeriodHw.set(stopId, thin);
          }
        }
      }
      // #897: the value reads null when the list it came from is a sparse overnight window; the
      // fallback choice, coverage and max gap stay as they were. Step 5 still weighs it.
      if (ph != null && pk === 'overnight' && isSparseOvernightWindow(isPooled && pooledPh == null ? own : times)) {
        sparseOvernightStopHw[stopId] = ph;
        continue;
      }
      if (ph != null) byPeriod[pk] = ph;
      // The range reads under worstWait's own conditions below: the merged list runs through the
      // period, and never overnight.
      // Only where the merged list's typical wait differs from the own value the stop falls back to: where they
      // match, the stop already reads the merged list's wait and keeps it (the scope Ryan approved).
      if (ph != null && isPooled && pooledPh == null && pooledReading?.worstWait != null && pooledReading.typical != null
        && pooledReading.typical !== ph && pk !== 'overnight' && runsThroughPeriod(times, start, end, computePeriodSustained(times)[pk])) {
        (rangePeriodHw[stopId] ??= {})[pk] = [pooledReading.typical, pooledReading.worstWait];
      }
      // Only where the merged list runs through the period (settled rule 5: departures on both
      // sides of its midpoint and no hole over BOUNDARY_DOMINANT_RATIO times its typical gap), so
      // a straggler and the next service's first trips never read "every 150". Never overnight:
      // the night check decides that period, and a failed one never falls back to a per-stop
      // overnight value (CIV-1349).
      else if (pooledReading?.worstWait != null && pk !== 'overnight'
        && runsThroughPeriod(times, start, end, computePeriodSustained(times)[pk])) {
        (worstWaitPeriodHw[stopId] ??= {})[pk] = pooledReading.worstWait;
      }
    }
    // The max gap, coverage and sustained flag describe the list the shown value came from:
    // the merged list where the pool published, the own pattern where it fell back.
    const fellBack = ownFallbackPeriodHw.get(stopId);
    const pickByPeriod = <T extends Partial<Record<PeriodKey, unknown>>>(merged: T, ownOnly: T): T => {
      if (!fellBack?.size) return merged;
      const out = { ...merged };
      for (const pk of fellBack) (out as Record<string, unknown>)[pk] = (ownOnly as Record<string, unknown>)[pk];
      return out;
    };
    allStopPeriodMaxGaps[stopId] = isPooled ? pickByPeriod(computePeriodMaxGaps(times), computePeriodMaxGaps(own)) : computePeriodMaxGaps(times);
    allStopPeriodCoverageHw[stopId] = isPooled ? pickByPeriod(computePeriodCoverageHeadways(times), computePeriodCoverageHeadways(own)) : computePeriodCoverageHeadways(times);
    if (Object.keys(byPeriod).length > 0) {
      allStopPeriodHw[stopId] = byPeriod;
      allStopPeriodSustained[stopId] = isPooled ? pickByPeriod(computePeriodSustained(times), computePeriodSustained(own)) : computePeriodSustained(times);
    }
    // Hourly: widen past a strict hour only when it doesn't already have >=3 departures on its
    // own, up to a 90-min window [h*60, h*60+90] so 30-min routes still show up (issue #282).
    allStopHourHw[stopId] = computeHourFigures(times, SPARKLINE_HOURS);
  }
  return { allStopHw, allStopHwPlain, allStopMiddayHwPlain, allStopPeriodHw, sparseOvernightStopHw, allStopPeriodCoverageHw, allStopPeriodMaxGaps, allStopPeriodSustained, allStopHourHw, ownFallbackHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw, worstWaitPeriodHw, rangePeriodHw };
}

/**
 * Stage 2 (CIV-226): the platform remap. Reads the first stop values to decide which drawn platforms read their station's list, and
 * where any did, re-reads the values on the remapped maps. Returns the stop maps after the remap with the values.
 */
function remapPlatformStops(ctx: RowStopContext, firstValues: StopValues) {
  const {
    shortName, dirId, day, gKey, stopMap, featureHeadsign, headsignMap, ownMetricStopMap, poolFor, departuresOf, childToParent, stopPatternsByKey,
  } = ctx;
  let { metricStopMap, pooled, stopMetricMap } = ctx;
  let values = firstValues;
  // CIV-226: a drawn child platform whose station the row also lists reads the station's list (Sound
  // Transit's alternating Link platforms held half the trips each, graded 60 and read every 20 on a line
  // every 10), unless another pattern of the route stops at that station (platformsAsStation). Only a
  // platform already drawn with a boardable value of its own: the drawn stop list never changes, and an
  // arrival-only platform (MBTA 120's Maverick bay) keeps its missing value. The row's own reading (its
  // stretches, tripSets) is untouched; the stop values, grades and floors below read the station.
  const ownDepartureTwin = departuresOf.get(ownMetricStopMap);
  const ownPatternKey = ownMetricStopMap === stopMap ? gKey
    : (featureHeadsign && ownMetricStopMap === headsignMap ? `${shortName}::${dirId}::${day}::${featureHeadsign}` : null);
  const platformStations = platformsAsStation(ownMetricStopMap, stopMap, childToParent,
    stopId => values.allStopHw[stopId] != null && (ownDepartureTwin == null || (ownDepartureTwin.get(stopId)?.length ?? 0) > 0),
    ownPatternKey ? stopId => stopPatternsByKey.get(ownPatternKey)?.get(stopId) : undefined);
  if (platformStations.remapped.size > 0) {
    metricStopMap = platformStations.map;
    pooled = poolFor(metricStopMap);
    stopMetricMap = pooled?.map ?? metricStopMap;
    values = readStopValues(stopMetricMap, metricStopMap, pooled);
  }
  return { ownDepartureTwin, platformStations, metricStopMap, pooled, stopMetricMap, values };
}

/**
 * Stage 3 (CIV-1071, #2271): the departure twins of the same lists, pooled with the same sharers, and the stops where the row's
 * trips only arrive.
 */
function poolDepartureTwins(
  ctx: RowStopContext,
  remap: Pick<ReturnType<typeof remapPlatformStops>, 'ownDepartureTwin' | 'platformStations' | 'metricStopMap' | 'pooled'>,
) {
  const { poolKey, ownMember, readOnlySharers, readOnlyOwnDeps, childToParent, leavesFromOf, stopSharersFor, stopDepsBySharedMember, readOnlyDepsOf } = ctx;
  const { ownDepartureTwin, platformStations, metricStopMap, pooled } = remap;
  // The departure twins of the same lists (CIV-1071), pooled with the same sharers.
  const departureMetricMap = ownDepartureTwin ? remapWith(ownDepartureTwin, platformStations.remapped) : metricStopMap;
  const departureSharers = pooled && ownMember
    ? { at: stopSharersFor(poolKey).get(ownMember), depsOf: (key: string) => stopDepsBySharedMember.get(`${poolKey}::${key}`) }
    : pooled && readOnlySharers ? { at: readOnlySharers, depsOf: readOnlyDepsOf(poolKey) } : null;
  const departurePooled = departureSharers
    ? buildPooledStopMap(departureMetricMap, departureSharers.at, departureSharers.depsOf, childToParent,
      ownMember ? stopDepsBySharedMember.get(`${poolKey}::${ownMember}`) : readOnlyOwnDeps)
    : null;
  // #2271 (CIV-4429): the stops where the row's trips only arrive (each its own last stop), unless a pattern pooled there
  // leaves from it: no published stop value there. Every value above, and every route figure, still reads the twin with
  // those arrivals.
  const pooledLeaves = (stopId: string) => !!departureSharers && !!departurePooled?.pooledStops.has(stopId)
    && [...(departureSharers.at?.get(childToParent.get(stopId) ?? stopId) ?? [])].some(key => {
      const deps = departureSharers.depsOf(key);
      return !!deps && !!leavesFromOf.get(deps)?.has(stopId);
    });
  const arrivalOnlyStops = arrivalOnlyStopsOf(ownDepartureTwin, ownDepartureTwin && leavesFromOf.get(ownDepartureTwin), platformStations.remapped, pooledLeaves);
  return { departureMetricMap, departurePooled, arrivalOnlyStops };
}

/** Stage 4a: the published stop values read on the departure twins (the served values themselves where the twin is the same map). */
function readDepartureValues(
  values: StopValues,
  metricStopMap: Map<string, number[]>,
  departureMetricMap: Map<string, number[]>,
  departurePooled: PooledStopMap | null,
): PublishedStopValues {
  const { allStopHw, allStopPeriodHw, allStopPeriodCoverageHw, worstWaitPeriodHw, rangePeriodHw } = values;
  return departureMetricMap === metricStopMap
    ? { allStopHw, allStopPeriodHw, allStopPeriodCoverageHw, worstWaitPeriodHw, rangePeriodHw }
    : readStopValues(departurePooled?.map ?? departureMetricMap, departureMetricMap, departurePooled);
}

/** Stage 4b (CIV-4675): the bay pooling over the departure values; a copy, so the row's own values stay as read. */
function withBayPooling(
  ctx: RowStopContext,
  rowDepartureValues: PublishedStopValues,
  arrivalOnlyStops: Set<string>,
  departureMetricMap: Map<string, number[]>,
): PublishedStopValues {
  const { headsignMap, departuresOf, leavesFromOf, childToParent } = ctx;
  // CIV-4675: a last stop split across the bays of one station reads every arrival to the row's destination at those
  // bays together (bayPooling.ts). Only the published stop values take it (copies: the route-level readings above never see it).
  const destinationTwin = headsignMap ? departuresOf.get(headsignMap) : undefined;
  const destinationLeaves = destinationTwin ? leavesFromOf.get(destinationTwin) : undefined;
  const destinationBays = destinationTwin
    ? [...destinationTwin].filter(([stopId, times]) => times.length > 0 && !destinationLeaves?.has(stopId)).map(([stopId]) => stopId)
    : [];
  const bayValues = pooledBayValues(arrivalOnlyStops, childToParent, destinationBays,
    stopId => destinationTwin?.get(stopId) ?? departureMetricMap.get(stopId), times => {
    const only = new Map([['bays', times]]);
    const v = readStopValues(only, only, null);
    return { hw: v.allStopHw.bays, periods: v.allStopPeriodHw.bays, coverage: v.allStopPeriodCoverageHw.bays };
  });
  if (bayValues.size === 0) return rowDepartureValues;
  const hw = { ...rowDepartureValues.allStopHw };
  const periods = { ...rowDepartureValues.allStopPeriodHw };
  const coverage = { ...rowDepartureValues.allStopPeriodCoverageHw };
  for (const [stopId, v] of bayValues) {
    if (v.hw != null && (hw[stopId] == null || v.hw < hw[stopId])) hw[stopId] = v.hw;
    const p = withBayPeriods(periods[stopId], v.periods);
    if (p) periods[stopId] = p;
    const c = withBayPeriods(coverage[stopId], v.coverage);
    if (c) coverage[stopId] = c as typeof coverage[string];
  }
  return { ...rowDepartureValues, allStopHw: hw, allStopPeriodHw: periods, allStopPeriodCoverageHw: coverage };
}

/**
 * Stage 5 (#690): the own-pattern stop values. The route-level fallbacks keep reading the own pattern, so pooled stop values never
 * reach a route-level value by a side door; only the pooled stops differ.
 */
export function ownPatternStopValues(
  values: StopValues,
  metricStopMap: Map<string, number[]>,
  pooled: PooledStopMap | null,
) {
  const { allStopHw, allStopPeriodHw } = values;
  // #690: the route-level fallbacks (all-stop median, branch detection, the minimum stop
  // headways the filter reads) keep reading the own pattern, so pooled stop values never
  // reach a route-level value by a side door. Only the pooled stops differ.
  const ownStopHw: Record<string, number> = { ...allStopHw };
  const ownStopPeriodHw: Record<string, Partial<Record<PeriodKey, number>>> = { ...allStopPeriodHw };
  for (const stopId of pooled?.pooledStops ?? []) {
    const own = [...(metricStopMap.get(stopId) ?? [])].sort((a, b) => a - b);
    const hw = headlineWindowValue(own, { typical: true });
    if (hw != null) ownStopHw[stopId] = hw; else delete ownStopHw[stopId];
    const byPeriod: Partial<Record<PeriodKey, number>> = {};
    for (const pk of Object.keys(PERIODS) as PeriodKey[]) {
      const ph = periodHeadwayInWindow(own, pk);
      if (ph != null) byPeriod[pk] = ph;
    }
    if (Object.keys(byPeriod).length > 0) ownStopPeriodHw[stopId] = byPeriod; else delete ownStopPeriodHw[stopId];
  }
  return { ownStopHw, ownStopPeriodHw };
}

/** Stage 6 (CIV-850): the rush-hour-only pattern's rush-period overlay. */
function rushPeriodOverlayOf(
  ctx: RowStopContext,
  metricStopMap: Map<string, number[]>,
  pooled: PooledStopMap | null,
  allStopPeriodHw: StopValues['allStopPeriodHw'],
) {
  const { feature, poolKey, featureHeadsign, featureShape, ownIsPattern, childToParent, readsRushPool, sharedPatternKey, stopDepsByRushMember, stopDepsBySharedMember, rushSharersFor } = ctx;
  // CIV-850: a rush-hour-only bus pattern's published stop values in the rush periods it runs read
  // what serves the stop, as #690 gives every other pattern: at a stop of a run it shares stop for
  // stop with a pool member, in AM or PM peak, when its own boarding departures there number at
  // least 3 in the window and give the stop a value, the merged list's pooled value
  // (pooledHeadwayInWindow: even gaps only, never worse than its own). lacmta 40 to Patsaouras
  // Transit Plaza: every 18-21 on its own, every 10-11 with the Division 13 trips between stops
  // 45 and 87. Only stopPeriodHeadways reads this. Its trips stay out of the pool, and its
  // headline, tier, all-day stop values, row periods and every route field keep its own trips (#720).
  const rushPeriodOverlay = new Map<string, Partial<Record<PeriodKey, number>>>();
  const rushMember = !pooled && readsRushPool(feature) && ownIsPattern
    ? sharedPatternKey(feature.properties.routeId as string, featureHeadsign, featureShape)
    : null;
  const rushOwnDeps = rushMember ? stopDepsByRushMember.get(`${poolKey}::${rushMember}`) : undefined;
  const rushSharers = rushMember && rushOwnDeps ? rushSharersFor(poolKey, rushMember) : undefined;
  if (rushMember && rushOwnDeps && rushSharers) {
    const rushPool = buildPooledStopMap(metricStopMap, rushSharers, key => stopDepsBySharedMember.get(`${poolKey}::${key}`), childToParent, rushOwnDeps);
    for (const stopId of rushPool.pooledStops) {
      const merged = rushPool.map.get(stopId) ?? [];
      const own = [...(metricStopMap.get(stopId) ?? [])].sort((a, b) => a - b);
      const boarding = rushOwnDeps.get(stopId) ?? [];
      for (const pk of ['amPeak', 'pmPeak'] as const) {
        const { start, end } = PERIODS[pk];
        if (allStopPeriodHw[stopId]?.[pk] == null) continue;
        if (boarding.filter(t => t >= start && t <= end).length < MIN_SCHEDULE_DEPARTURES) continue;
        const value = pooledHeadwayInWindow(merged, start, end, MIN_SCHEDULE_DEPARTURES, false, own);
        if (value == null || value === allStopPeriodHw[stopId]?.[pk]) continue;
        rushPeriodOverlay.set(stopId, { ...(rushPeriodOverlay.get(stopId) ?? {}), [pk]: value });
      }
    }
  }
  return rushPeriodOverlay;
}

/** Stage 7 (CIV-1389, #1088): the pooled pattern's peaks that also count the route's rush-hour-only patterns. */
function siblingRushOverlayOf(
  ctx: RowStopContext,
  pooled: PooledStopMap | null,
  departureMetricMap: Map<string, number[]>,
  rowDepartureValues: PublishedStopValues,
) {
  const { feature, gKey, poolKey, ownMember, rushHourOnlyFeatures, departuresOf, childToParent, stopDepsByGroup, stopDepsBySharedMember, stopDepsByRushMember, stopSharersFor, rushPatternKeys, rushSharersFor } = ctx;
  // CIV-1389 (#1088, Ryan's decision): the other way round. A pooled bus pattern's AM and PM peak stop
  // values also count the boarding departures of the route's rush-hour-only patterns at the stops they
  // share with it stop for stop (rushSharersFor, the CIV-850 run), in a peak only where the rush
  // pattern's own departures at that stop run through it (3 in the window, settled rule 5). TTC 102 to
  // Warden at 4220 PM left out the 102C trips via Dynamic Dr and read its longest wait as 22, for a
  // bus at least every 15. The merged list is read as the pool is (pooledReadingInWindow on the
  // departure lists the row publishes): its pooled value, or where that is refused and the slot has
  // no value of its own, its worst wait (CIV-1072); either only when more frequent than what the stop
  // shows now, and only where the merged list holds every boarding departure of the route direction
  // at the stop in that period. Only stopPeriodHeadways reads this. The rush pattern never joins the shared pool
  // (#720): its trips stay in stopDepsByRushMember (stop_times and frequency expansion alike), so no
  // headline, tier, all-day or row value, shared-stretch label or route field reads them, and the
  // rush row keeps its own values. A rush pattern whose headsign already pools is in the pool once.
  const siblingRushOverlay = new Map<string, Partial<Record<PeriodKey, number>>>();
  if (pooled && ownMember && !rushHourOnlyFeatures.has(feature)) {
    const RUSH = 'rush::';
    const sharersWithRush = new Map<string, Set<string>>();
    const rushPrefix = `${poolKey}::`;
    for (const key of rushPatternKeys()) {
      if (!key.startsWith(rushPrefix) || stopDepsBySharedMember.has(key)) continue;
      const member = key.slice(rushPrefix.length);
      for (const [stationKey, members] of rushSharersFor(poolKey, member) ?? []) {
        if (!members.has(ownMember)) continue;
        const set = sharersWithRush.get(stationKey) ?? new Set<string>();
        set.add(`${RUSH}${member}`);
        sharersWithRush.set(stationKey, set);
      }
    }
    if (sharersWithRush.size > 0) {
      const ownSharers = stopSharersFor(poolKey).get(ownMember);
      for (const [stationKey, members] of ownSharers ?? []) {
        const set = sharersWithRush.get(stationKey);
        if (set) members.forEach(m => set.add(m));
      }
      const depsOf = (key: string) => key.startsWith(RUSH)
        ? stopDepsByRushMember.get(`${poolKey}::${key.slice(RUSH.length)}`)
        : stopDepsBySharedMember.get(`${poolKey}::${key}`);
      const groupMap = stopDepsByGroup.get(gKey);
      const groupDepartures = groupMap ? departuresOf.get(groupMap) : undefined;
      const withRush = buildPooledStopMap(departureMetricMap, sharersWithRush, depsOf, childToParent, stopDepsBySharedMember.get(`${poolKey}::${ownMember}`));
      for (const stopId of withRush.pooledStops) {
        const rushMembers = [...(sharersWithRush.get(childToParent.get(stopId) ?? stopId) ?? [])].filter(key => key.startsWith(RUSH));
        const rushTimes = rushMembers.flatMap(key => depsOf(key)?.get(stopId) ?? []).sort((a, b) => a - b);
        if (rushTimes.length === 0) continue;
        const merged = withRush.map.get(stopId) ?? [];
        const own = [...(departureMetricMap.get(stopId) ?? [])].sort((a, b) => a - b);
        if (!groupDepartures) continue;
        // Every boarding departure of the route direction at this stop (a station: its platforms).
        const routeTimes = groupDepartures.get(stopId)
          ?? [...groupDepartures].flatMap(([id, times]) => (childToParent.get(id) === stopId ? times : []));
        const mergedSet = new Set(merged);
        for (const pk of ['amPeak', 'pmPeak'] as const) {
          const { start, end } = PERIODS[pk];
          if (rushTimes.filter(t => t >= start && t <= end).length < MIN_SCHEDULE_DEPARTURES) continue;
          if (!runsThroughPeriod(rushTimes, start, end, computePeriodSustained(rushTimes)[pk])) continue;
          // Never add the rush trips while a trip of the route that boards here in the period is
          // left out of the list (a pattern outside the pool): the gap it fills or shows must count.
          // TransLink 4 to UBC Saturday AM: the 06:23 To Blanca trip, outside the pool, hid a
          // 35-minute gap and the stops read every 20 for a bus every 22-23.
          if (routeTimes.some(t => t >= start && t <= end && !mergedSet.has(t))) continue;
          const ownValue = rowDepartureValues.allStopPeriodHw[stopId]?.[pk];
          const current = ownValue ?? rowDepartureValues.worstWaitPeriodHw[stopId]?.[pk];
          const reading = pooledReadingInWindow(merged, start, end, MIN_SCHEDULE_DEPARTURES, false, own);
          const value = reading.value
            ?? (ownValue == null && reading.worstWait != null && runsThroughPeriod(merged, start, end, computePeriodSustained(merged)[pk]) ? reading.worstWait : null);
          if (value == null || (current != null && value >= current)) continue;
          siblingRushOverlay.set(stopId, { ...(siblingRushOverlay.get(stopId) ?? {}), [pk]: value });
        }
      }
    }
  }
  return siblingRushOverlay;
}

/** Stage 8: the coverage stops, and the published `stopPeriodCoverageHeadways` on the feature. Coverage needs only one departure, so it is published before the legacy median bail-outs. */
function publishCoverageStops(ctx: RowStopContext, metricStopMap: Map<string, number[]>, loneDepartureValues: PublishedStopValues) {
  const { feature, isMapless, maplessStopProjection, stopsById, shapePts, MAX_STOP_DEV2 } = ctx;
  // Project separately to keep historical stopOrder and geometry completely unchanged.
  const coverageStops = isMapless
    ? maplessStopProjection
    : projectStopsOntoShape([...metricStopMap.keys()], stopsById, shapePts).filter(p => p.dev2 <= MAX_STOP_DEV2);
  feature.properties.stopPeriodCoverageHeadways = Object.fromEntries(
    coverageStops.map(({ stopId }) => [stopId, loneDepartureValues.allStopPeriodCoverageHw[stopId]]),
  );
  return coverageStops;
}

/**
 * Computes the row's stop values (Step 1 onward to the coverage stops) and publishes
 * `stopPeriodCoverageHeadways` on `ctx.feature`. Returns the stop maps after the platform remap
 * (`metricStopMap`, `pooled`, `stopMetricMap`), which processStopRow assigns to its own lets.
 */
export function computeRowStopValues(ctx: RowStopContext) {
  const { loneDepartures } = ctx;
  // Step 1: compute all-day, per-period, and per-hour headways for every stop in the route+dir group.
  const firstValues = readStopValues(ctx.stopMetricMap, ctx.metricStopMap, ctx.pooled);
  const { ownDepartureTwin, platformStations, metricStopMap, pooled, stopMetricMap, values } = remapPlatformStops(ctx, firstValues);
  const {
    allStopHw, allStopHwPlain, allStopMiddayHwPlain, allStopPeriodHw, sparseOvernightStopHw, allStopPeriodCoverageHw, allStopPeriodMaxGaps,
    allStopPeriodSustained, allStopHourHw, ownFallbackHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw,
  } = values;
  const pieceReading = pieceReadingFromEnv();
  const { departureMetricMap, departurePooled, arrivalOnlyStops } = poolDepartureTwins(ctx, { ownDepartureTwin, platformStations, metricStopMap, pooled });
  const rowDepartureValues = readDepartureValues(values, metricStopMap, departureMetricMap, departurePooled);
  const departureValues = withBayPooling(ctx, rowDepartureValues, arrivalOnlyStops, departureMetricMap);
  const { ownStopHw, ownStopPeriodHw } = ownPatternStopValues(values, metricStopMap, pooled);
  const rushPeriodOverlay = rushPeriodOverlayOf(ctx, metricStopMap, pooled, allStopPeriodHw);
  const siblingRushOverlay = siblingRushOverlayOf(ctx, pooled, departureMetricMap, rowDepartureValues);
  // CIV-4659 (Ryan: "A trip that runs alone on its pattern counts in the figures at the stops it serves, never in the route's own
  // figure"): the stop card's per-stop figures (stopHeadways, stopPeriodHeadways, coverage, range lows, worst waits) re-read, at each
  // stop a lone trip serves, the stop's departures with the lone ones added (to the merged list where the stop pools). Only those
  // fields read loneDepartureValues; departureValues stays lone-free for everything a piece, overlay, shared stretch, toward reading
  // or route step reads (the map overlays moved when they read the lone-augmented values). A stop the row's own trips do not serve
  // keeps the lone-only handling in the stop card (shared/stopRoutes.ts).
  const loneDepartureValues = withLoneDepartures(departureValues, loneDepartures, departureMetricMap, departurePooled, readStopValues);
  // CIV-7591: the stop card's own copy leaves out the trips that end at the stop. Everything else keeps the values above.
  const directionTwin = ctx.departuresOf.get(ctx.stopMap), headsignTwin = ctx.headsignMap ? ctx.departuresOf.get(ctx.headsignMap) : undefined;
  const directionEndings = directionTwin && ctx.endingsOf.get(directionTwin), ownEndings = ownDepartureTwin && ctx.endingsOf.get(ownDepartureTwin);
  const headsignEndings = headsignTwin && ctx.endingsOf.get(headsignTwin);
  const leavingOnly = (stopId: string, list: readonly number[]) => {
    const at = platformStations.remapped.get(stopId) ?? stopId;
    const ending = directionEndings?.get(at), ownEnding = ownEndings?.get(at);
    return ending?.length || ownEnding?.length ? withoutEndings(list, ending, directionTwin?.get(at) ?? [], ownEnding, ownDepartureTwin?.get(at)) : undefined;
  };
  const leavingValues = directionEndings?.size || ownEndings?.size
    ? withLoneDepartures(departureValues, loneDepartures, departureMetricMap, departurePooled, readStopValues, leavingOnly) : loneDepartureValues;
  // The row's own buses at a stop that people can board and ride on; undefined where that is all of them. A last stop marked as set-down
  // only is in the row's list and not in its twin (Québec City 80 at Les Saules). A row nobody can board anywhere has no twin (London 13's
  // trips from WELLBRA2 to White Oaks Mall).
  const ownLeavingAt = (stopId: string) => {
    const ending = headsignEndings?.get(stopId), boards = headsignTwin?.get(stopId) ?? [];
    if (ending?.length) return withoutEndings(boards, ending, boards);
    return new Set(boards).size < new Set(ctx.headsignMap?.get(stopId) ?? []).size ? [...boards] : undefined;
  };
  const coverageStops = publishCoverageStops(ctx, metricStopMap, loneDepartureValues);
  return {
    metricStopMap, pooled, stopMetricMap,
    allStopHw, allStopHwPlain, allStopMiddayHwPlain, allStopPeriodHw, sparseOvernightStopHw, allStopPeriodCoverageHw,
    allStopPeriodMaxGaps, allStopPeriodSustained, allStopHourHw, ownFallbackHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw,
    platformStations, departureMetricMap, pieceReading, departurePooled, departureValues, loneDepartureValues, leavingValues, ownLeavingAt, ownStopHw, ownStopPeriodHw,
    rushPeriodOverlay, siblingRushOverlay, coverageStops, computeStopValues: readStopValues, arrivalOnlyStops,
  };
}

/**
 * #2271 (CIV-4429): the stops of a departure twin that no visit leaves from, only trips arriving at their own last stop. A
 * remapped platform (CIV-226) leaves wherever its station does; a stop where a pooled pattern leaves is kept. No twin: no
 * stop is left out.
 */
export function arrivalOnlyStopsOf(
  twin: ReadonlyMap<string, number[]> | null | undefined,
  leavesFrom: ReadonlySet<string> | undefined,
  remapped: ReadonlyMap<string, string>,
  /** Whether another pattern pooled at the stop leaves from it (rowStopValues). */
  pooledLeaves: (stopId: string) => boolean = () => false,
): Set<string> {
  const out = new Set<string>();
  if (!twin) return out;
  const leaves = (stopId: string | undefined) => stopId !== undefined && (leavesFrom?.has(stopId) ?? false);
  for (const [stopId, times] of twin) {
    if (times.length > 0 && !leaves(stopId) && !leaves(remapped.get(stopId)) && !pooledLeaves(stopId)) out.add(stopId);
  }
  return out;
}