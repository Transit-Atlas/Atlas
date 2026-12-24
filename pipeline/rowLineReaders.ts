/**
 * The row's line readers (CIV-4260, split out of rowHeadline.ts): terminal reading times, the #690 destination pool,
 * the drawn pattern, the #865 sibling terminal, the midday variant and the worst-stop floors. Moved with no change to
 * any value; rowHeadline.ts re-exports makeRowLineReaders so process-core keeps its import.
 */
import { PERIOD_MINUTES as PERIODS, type PeriodKey } from '../shared/config.js';
import { TIER_MAXES } from '../shared/rules/frequency.js';
import type { DayName, DayType, GtfsData } from '../types/gtfs.js';
import { computePeriodHeadways, computePeriodSustained, HEADLINE_WINDOWS, TIER_RANK } from './headway-utils.js';
import { drawnStopsBeforeTerminal, type stopReading } from './drawnStops.js';
import { haversineDistance } from './utils.js';
import { projectStopsOntoShape } from './geometry.js';
import { boardsAt } from './stopEligibility.js';
import { liftTierOnDestinationPool, pooledDaytimeWindow, pooledMiddayWorstWait, pooledStepOneHeadway } from './routeGrading.js';
import { runsThroughPeriod } from './stretchPeriods.js';
import { hasMiddayReading, scopedTerminalHeadline } from './terminalReadings.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { computeRowStopValues } from './rowStopValues.js';
import type { StopDepIndex } from './stopDepartureIndex.js';
import type { createSharedPools } from './sharedPools.js';
import type { chooseStopMap } from './stopMapChoice.js';

type SharedPools = ReturnType<typeof createSharedPools>;
type StopMapChoice = ReturnType<typeof chooseStopMap>;
type RowStopValues = ReturnType<typeof computeRowStopValues>;
type Weekday = { name: DayName; tripIds: Set<string> };
/** The drawn stops' every-gap grades (CIV-152), filled by setPublishedStopTiers and read by the pieces that grade on them. */
type PublishedTiers = { current: Record<string, string> | null };

export interface RowLineContext {
  feature: GeoJsonFeature;
  shortName: string;
  dirId: string;
  day: string;
  poolKey: string;
  featureHeadsign: ReturnType<StopDepIndex['featureMetricHeadsign']>;
  headsignMap: StopMapChoice['headsignMap'];
  featureRoute: { route_type?: string } | undefined;
  metricStopMap: Map<string, number[]>;
  ownMetricStopMap: Map<string, number[]>;
  stopMetricMap: Map<string, number[]>;
  pooled: RowStopValues['pooled'];
  platformStations: RowStopValues['platformStations'];
  coverageStops: RowStopValues['coverageStops'];
  allStopHw: RowStopValues['allStopHw'];
  allStopPeriodHw: RowStopValues['allStopPeriodHw'];
  ownFallbackHw: RowStopValues['ownFallbackHw'];
  ownFallbackPeriodHw: RowStopValues['ownFallbackPeriodHw'];
  thinPoolFallbackPeriodHw: RowStopValues['thinPoolFallbackPeriodHw'];
  dropOffOnlyStops: ReadonlySet<string>;
  isMapless: boolean;
  maplessStopProjection: Array<{ stopId: string; t: number; dev2: number }>;
  stopsById: Map<string, { lat: number; lon: number }>;
  shapePts: [number, number][];
  MAX_STOP_DEV2: number;
  readStop: (stopId: string) => ReturnType<typeof stopReading>;
  branchTerminalTimes: (hsKey: string, shapeStopIds: readonly string[], terminalId: string, fullOuterThird?: boolean, skippable?: ReadonlySet<string>) => number[];
  branchPoolTrips: (hsKey: string, shapeStopIds: readonly string[], fullOuterThird?: boolean, weekday?: Weekday, skippable?: ReadonlySet<string>) => Map<string, Map<string, number>>;
  /** Live reads of processGtfsBuffer's branch index, which buildBranchIndex fills on first use. */
  getStopTimeIdxByTrip: () => Map<string, number[]> | null;
  getTripsByHsKey: () => Map<string, string[]> | null;
  buildBranchIndex: () => void;
  gtfs: Pick<GtfsData, 'stopTimes'>;
  childToParent: Map<string, string>;
  ownMember: ReturnType<SharedPools['sharedPatternKey']> | null;
  middayMembers: SharedPools['middayMembers'];
  drawnMembers: SharedPools['drawnMembers'];
  drawnHeadsigns: (poolKey: string) => ReadonlySet<string>;
  stopDepsByHeadsignGroup: StopDepIndex['stopDepsByHeadsignGroup'];
  MIN_POOLED_TIER_DEPARTURES: number;
  SIBLING_TERMINAL_MAX_METERS: number;
  SIBLING_TERMINAL_MIN_STOPS: number;
}

type DrawnPatternStops = () => Array<{ stopId: string; t: number }>;
type FloorStop = (stopId: string, readable: (stopId: string) => boolean, overnight?: boolean) => string | null;
type ServedByFewerTrips = (pool: readonly number[] | null) => string[];
type TerminalReadTimes = (stopId: string | undefined | null) => number[] | undefined;

function makeTerminalReadTimes(ctx: RowLineContext) {
  const { platformStations, metricStopMap, ownMetricStopMap } = ctx;
  // CIV-226: the row's own terminal reading (headline times, period fallbacks, hour chart) stays on the
  // own map, except where the terminal itself is a remapped platform: there the station is what riders
  // at the terminal get (the 2 Line toward Downtown Redmond alternates E31-T1 and E31-T2, every 10 together).
  const terminalReadTimes = (stopId: string | undefined | null): number[] | undefined =>
    stopId ? (platformStations.remapped.has(stopId) ? metricStopMap : ownMetricStopMap).get(stopId) : undefined;
  return terminalReadTimes;
}

function makeDrawnPatternStops(ctx: RowLineContext) {
  const { isMapless, maplessStopProjection, stopMetricMap, stopsById, shapePts, MAX_STOP_DEV2 } = ctx;
  // #771: the drawn non-terminal stops served by fewer distinct departures than the destination
  // pool: stops some variants skip (MTA Silver's Morgan State stops, a branch's own tail). A
  // stop every pooled trip serves reads the same trips in a shifted clock window (basin 1
  // Saturday: 60/120 alternation reads 120 at the first stops and 80 further on), so it adds
  // nothing and is left out. Every stop of the drawn pattern counts, with or without an all-day
  // value (Step 2 keeps only valued stops): a peak-only outer tail is the worst of the line.
  let drawnPatternStopsMemo: Array<{ stopId: string; t: number }> | null = null;
  const drawnPatternStops = (): Array<{ stopId: string; t: number }> => drawnPatternStopsMemo ??= isMapless
    ? maplessStopProjection
    : projectStopsOntoShape([...stopMetricMap.keys()], stopsById, shapePts).filter(p => p.dev2 <= MAX_STOP_DEV2);
  return drawnPatternStops;
}

function makePooledHeadlineTimes(ctx: RowLineContext, deps: { terminalReadTimes: TerminalReadTimes; drawnPatternStops: DrawnPatternStops; floorStop: FloorStop; servedByFewerTrips: ServedByFewerTrips }) {
  const { feature, shortName, dirId, day, featureHeadsign, featureRoute, metricStopMap, coverageStops, allStopHw, allStopPeriodHw, ownFallbackHw, ownFallbackPeriodHw, thinPoolFallbackPeriodHw, dropOffOnlyStops, branchTerminalTimes, branchPoolTrips, MIN_POOLED_TIER_DEPARTURES } = ctx;
  const { terminalReadTimes, drawnPatternStops, floorStop, servedByFewerTrips } = deps;
  // #690: the line's destination pool at its terminal, the same branch-scoped sample #728
  // grades the tier on (the headsign's trips serving at least two thirds of the drawn stops
  // and every stop of the last third). When it has at least MIN_POOLED_TIER_DEPARTURES
  // departures and more than the own pattern, the headline and the period values read it,
  // so a same-destination service split over several shapes reads the whole service (RFTA L:
  // five hourly shapes, every 30 combined). A pool that adds nothing leaves the own pattern,
  // and a different branch joining for the last stops never qualifies (it misses the drawn
  // stops), so the headline never reads a shared terminal's combined frequency.
  const pooledHeadlineTimes = (terminalId: string | undefined): number[] | null => {
    if (!featureHeadsign || !terminalId || coverageStops.length < 2) return null;
    if (feature.properties.serviceClass === 'irregular' || feature.properties.tier === 'span') return null;
    const own = new Set(metricStopMap.get(terminalId) ?? []).size;
    const hsKey = `${shortName}::${dirId}::${day}::${featureHeadsign}`;
    const coverageIds = coverageStops.map(p => p.stopId);
    // #771: a trip that skips one last-third stop also counts when the skipped-stop floor
    // (worstDrawnStopHw and the period floor) reads that stop: a drawn stop before the
    // terminal and its drop-off-only tail, with an all-day reading of its own service. The
    // line then never reads better than the skipped stop. Used only when every stop a pool
    // trip skips is one the floor counts (served by fewer departures than the pool).
    const allDayReadable = (id: string) => !ownFallbackHw.has(id) && allStopHw[id] != null;
    const floorStops = new Set(drawnStopsBeforeTerminal(drawnPatternStops().map(p => p.stopId), dropOffOnlyStops)
      .filter(id => id !== terminalId && floorStop(id, allDayReadable) != null && allDayReadable(id)));
    const strictPool = branchTerminalTimes(hsKey, coverageIds, terminalId, true);
    let pool = strictPool;
    if (floorStops.size > 0) {
      const loose = branchPoolTrips(hsKey, coverageIds, true, undefined, floorStops);
      const strict = branchPoolTrips(hsKey, coverageIds, true);
      if (loose.size > strict.size) {
        const loosePool = branchTerminalTimes(hsKey, coverageIds, terminalId, true, floorStops);
        const outerThird = coverageIds.slice(Math.floor(coverageIds.length * 2 / 3));
        const skipped = new Set<string>();
        for (const [tid, byStop] of loose) {
          if (strict.has(tid)) continue;
          for (const id of outerThird) if (!byStop.has(id)) skipped.add(id);
        }
        const floored = new Set(servedByFewerTrips(loosePool));
        // The period floor must read each skipped stop in every period the pool reads, or the
        // pool's value would stand alone there (pace 241 to Cumberland, AM peak: the pool runs
        // every 40 while Dee/Talcott, which two of its trips skip, waits 118 with no AM value).
        const poolPeriods = computePeriodHeadways([...loosePool].sort((a, b) => a - b));
        const periodCovered = (id: string, pk: PeriodKey) => thinPoolFallbackPeriodHw.get(id)?.get(pk) != null
          || (!ownFallbackPeriodHw.get(id)?.has(pk) && allStopPeriodHw[id]?.[pk] != null);
        const covered = (id: string) => floored.has(id)
          && (Object.keys(PERIODS) as PeriodKey[]).every(pk => poolPeriods[pk] == null || periodCovered(id, pk));
        if ([...skipped].every(covered)) pool = loosePool;
      }
    }
    const n = new Set(pool).size;
    if (n < MIN_POOLED_TIER_DEPARTURES || n <= own) return null;
    const sorted = [...pool].sort((a, b) => a - b);
    const ownTimes = [...(metricStopMap.get(terminalId) ?? [])];
    // #1534: a pool qualifies with an even midday or PM-peak reading of its own, the same window
    // order a single shape gets, so a midday hole no longer hands the headline to the drawn
    // shape's thin two-gap mean (fairfax 334: 180 for a pool every 30 at PM peak). The pool must
    // run through that window by the settled period checks (#567-#571), so a few trips at one
    // end of it (ttc 504 to Broadview and Queen: five trips 09:08-11:29, then 19:56) or a
    // night route's pre-dawn pieces never pool into a headline.
    const runsThrough = (pk: 'midday' | 'pmPeak') => runsThroughPeriod(sorted, PERIODS[pk].start, PERIODS[pk].end, computePeriodSustained(sorted)[pk]);
    const daytimeWindow = pooledDaytimeWindow(sorted, ownTimes);
    if (daytimeWindow && runsThrough(daytimeWindow)) return sorted;
    // So does an uneven midday run through by the pool whose longest wait beats the own midday
    // (lacmta 108: the pool alternates 10, 10, 20 against the drawn shape's own 40;
    // terminalReading reads that wait).
    if (pooledMiddayWorstWait(sorted, terminalReadTimes(terminalId) ?? []) != null && runsThrough('midday')) return sorted;
    // Otherwise the pool must be all-day service with daytime departures of its own (the same
    // guard as the thin-shape rescue), and even enough to read as one service
    // (pooledHeadwayInWindow's guard): two branches bunched 3 minutes apart keep the own
    // pattern's headline.
    if (!scopedTerminalHeadline(sorted, day as DayType, featureRoute?.route_type ?? '')) return null;
    return pooledStepOneHeadway(sorted, ownTimes) != null ? sorted : null;
  };
  return pooledHeadlineTimes;
}

function makeTerminalReadsSibling(ctx: RowLineContext, drawnPatternStops: DrawnPatternStops, tiers: PublishedTiers) {
  const { shortName, dirId, day, featureHeadsign, isMapless, pooled, readStop, getStopTimeIdxByTrip, getTripsByHsKey, buildBranchIndex, gtfs, childToParent, stopsById, SIBLING_TERMINAL_MAX_METERS, SIBLING_TERMINAL_MIN_STOPS } = ctx;
  // #865: the drawn terminal is the one drawn stop that does not pool, while a sibling pattern
  // under the same headsign ends at another terminal within SIBLING_TERMINAL_MAX_METERS
  // (Brantford 3073 to Lynden Park Mall: Sinclair Blvd 203 m from Brantford Medical Centre,
  // every other stop pooled every 30 all day, the Sinclair terminal alone with no midday).
  // The line then reads its period values at the last pooled stop, and the terminal's missing
  // grade does not refuse the tier lift. The terminal's own geometry and service stay drawn.
  let terminalReadsSiblingMemo: { reads: boolean; terminal: string | null; lastPooled: string | null } | null = null;
  const terminalReadsSibling = () => terminalReadsSiblingMemo ??= (() => {
    const publishedStopTiers = tiers.current;
    const none = { reads: false, terminal: null, lastPooled: null };
    if (isMapless || !pooled || !featureHeadsign) return none;
    const drawn = drawnPatternStops();
    if (drawn.length < SIBLING_TERMINAL_MIN_STOPS) return none;
    const terminal = drawn[drawn.length - 1].stopId;
    if (pooled.pooledStops.has(terminal)) return none;
    // A terminal with a grade of its own speaks for the line: the route tier stays the worst drawn
    // stop's (King County Metro 107's Renton bays grade 60 and 30 on their own trips). Only an
    // ungraded terminal (Brantford 9's Sinclair stop: no midday reading) defers to the sibling.
    if (publishedStopTiers ? publishedStopTiers[terminal] != null : readStop(terminal).hasReading) return none;
    const before = drawn.slice(0, -1);
    if (!before.some(p => pooled.pooledStops.has(p.stopId))) return none;
    if (!before.every(p => pooled.pooledStops.has(p.stopId) || !readStop(p.stopId).hasReading)) return none;
    const lastPooled = [...before].reverse().find(p => pooled.pooledStops.has(p.stopId))?.stopId ?? null;
    if (!lastPooled) return none;
    if (!getStopTimeIdxByTrip() || !getTripsByHsKey()) buildBranchIndex();
    const stopTimeIdxByTrip = getStopTimeIdxByTrip(), tripsByHsKey = getTripsByHsKey();
    const here = stopsById.get(terminal);
    if (!here) return none;
    const sts = gtfs.stopTimes ?? [];
    const station = (stopId: string) => childToParent.get(stopId) ?? stopId;
    const drawnStations = new Set(drawn.map(p => station(p.stopId)));
    const beforeStations = before.map(p => station(p.stopId));
    const hsTrips = tripsByHsKey!.get(`${shortName}::${dirId}::${day}::${featureHeadsign}`) ?? [];
    // A drop-off-only terminal never pools by design (#879's class), so it is not this case.
    let terminalBoards = false;
    // The sibling is another terminal, not a short turn: its last stop is not a drawn stop, it
    // serves every drawn stop but the terminal (Brantford 3073: 33 of 34), and it ends within
    // SIBLING_TERMINAL_MAX_METERS of the drawn terminal.
    let nearSibling = false;
    for (const tid of hsTrips) {
      const idx = stopTimeIdxByTrip!.get(tid);
      if (!idx || idx.length === 0) continue;
      let last = idx[0];
      for (const i of idx) if (Number(sts[i].stop_sequence) > Number(sts[last].stop_sequence)) last = i;
      const lastStop = sts[last].stop_id;
      if (station(lastStop) === station(terminal)) {
        if (boardsAt(sts[last])) terminalBoards = true;
        continue;
      }
      if (nearSibling || drawnStations.has(station(lastStop))) continue;
      const served = new Set(idx.map(i => station(sts[i].stop_id)));
      if (!beforeStations.every(s => served.has(s))) continue;
      const there = stopsById.get(lastStop);
      if (there && haversineDistance(here.lat, here.lon, there.lat, there.lon) <= SIBLING_TERMINAL_MAX_METERS) nearSibling = true;
    }
    return nearSibling && terminalBoards ? { reads: true, terminal, lastPooled } : none;
  })();
  const settleStopIds = (ids: readonly string[]): string[] => terminalReadsSibling().reads ? ids.filter(id => id !== terminalReadsSibling().terminal) : [...ids];
  return { terminalReadsSibling, settleStopIds };
}

function makeMiddayVariant(ctx: RowLineContext) {
  const { feature, poolKey, featureHeadsign, headsignMap, metricStopMap, isMapless, ownMember, middayMembers, drawnMembers, drawnHeadsigns, stopDepsByHeadsignGroup } = ctx;
  // A variant of a line with midday service elsewhere (a short turn, a peak branch, a
  // peak-only rail pattern) is limited and has no headline: its own terminal has no midday
  // reading while another pattern of the same route, direction and day has one (manager's
  // narrowed decision, 2026-10-14: njt-rail Montclair-Boonton M to Hoboken beside the all-day
  // line, pace 807, mbta 134, septa 1, go 18J). A line with no midday sibling keeps today's
  // reading: a route every two hours all day, or a peak-only line on its own (actransit W),
  // is real service, not "limited". Night patterns (under half their own departures 6-22h)
  // keep their overnight headline.
  const middayVariant = (terminalId: string | undefined): boolean => {
    if (!terminalId || isMapless || feature.properties.serviceClass === 'irregular' || feature.properties.tier === 'span') return false;
    // The own list, or the destination's: a thin shape that won dedupe for an all-day
    // destination (ttc 96B, 9 early trips of a headsign served all day) is that line, not a
    // variant of it.
    if (hasMiddayReading(metricStopMap.get(terminalId)) || hasMiddayReading(headsignMap?.get(terminalId))) return false;
    let deps = 0; let daytime = 0;
    for (const times of metricStopMap.values()) {
      // Judged like the siblings (middayMembers: a reading at any stop): a pattern with a
      // midday reading at its origin but three arrivals at its last stop is not a variant
      // (dayton 06 Saturday via Pentagon, every two hours, both directions went dark).
      if (hasMiddayReading(times)) return false;
      deps += times.length; daytime += times.filter(t => t >= HEADLINE_WINDOWS.allDay.start && t <= HEADLINE_WINDOWS.allDay.end).length;
    }
    if (deps === 0 || daytime * 2 < deps) return false;
    const siblings = middayMembers(poolKey);
    const drawn = drawnMembers(poolKey);
    // Siblings are keyed by short name; only members of this route id count (two routes can
    // share a short name).
    const ownRouteId = feature.properties.routeId as string;
    if ([...siblings].some(member => member !== ownMember && drawn.has(member) && member.startsWith(`${ownRouteId}|`))) return true;
    // A drawn sibling under another headsign whose headsign group has a midday reading, judged
    // the same way on the own side: the own headsign's group with a reading at any stop is the
    // line itself (capmetro 550 NB: per-trip shapes, every 34 as a group).
    const ownGroup = featureHeadsign ? stopDepsByHeadsignGroup.get(`${poolKey}::${featureHeadsign}`) : undefined;
    if (ownGroup && [...ownGroup.values()].some(times => hasMiddayReading(times))) return false;
    return [...drawnHeadsigns(poolKey)].some(key => {
      const [routeId, headsign] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
      if (routeId !== ownRouteId || headsign === featureHeadsign) return false;
      const group = stopDepsByHeadsignGroup.get(`${poolKey}::${headsign}`);
      return !!group && [...group.values()].some(times => hasMiddayReading(times));
    });
  };
  return middayVariant;
}

function makeLineRunsByDay(ctx: RowLineContext) {
  const { stopMetricMap } = ctx;
  // A drawn stop has a real all-day reading when its list has at least
  // MIN_ALL_DAY_TERMINAL_DEPARTURES unique departures over 6-22h: the thin-shape rescue's
  // count, without its burst, window or sustained-median requirements, so a peak-only commuter
  // line (actransit W weekday, six AM trips in 90 minutes) and a peak-heavy line with a midday
  // hole (ttc 100 via Linkwood) still read. Without one the stop is drawn limited and
  // left out of the headline and the period floors (CIV-150: cta J14 Saturday read 455 from a
  // two-trip tail under segments every 10; nine lines lost their headline to one such stop).
  // Every headway-to-tier step on the route reads the one grading scale (TIER_MAXES, every mode,
  // CIV-1813), so a 4-minute people mover graded 5 is never degraded to the public scale's 10
  // (settleTier, the rescue, the worst reading stop and the stop grades' headway cap).
  // That count is stopReading's hasReading. The floors below count a stop only where riders board and its departures
  // are not bunched into one burst (countsInFloor, CIV-209), so a drop-off-only stop or a bunched handful never sets
  // the headline.
  // The line runs by day when at least half of its stop departures fall in 6-22h; a night
  // route (actransit 800 Sunday) keeps its overnight headline and is never "limited" here.
  const lineRunsByDay = (): boolean => {
    let deps = 0, daytime = 0;
    for (const times of stopMetricMap.values()) { deps += times.length; daytime += times.filter(t => t >= HEADLINE_WINDOWS.allDay.start && t <= HEADLINE_WINDOWS.allDay.end).length; }
    return daytime * 2 >= deps;
  };
  return lineRunsByDay;
}

function makeServedByFewerTrips(ctx: RowLineContext, drawnPatternStops: DrawnPatternStops) {
  const { dropOffOnlyStops, stopMetricMap, readStop } = ctx;
  const servedByFewerTrips = (pool: readonly number[] | null): string[] => {
    if (!pool) return [];
    const poolCount = new Set(pool).size;
    // The terminal and the drop-off-only stops that run up to it are left out (#1116, CIV-994). Any other drop-off-only
    // stop (a layover first stop no rider boards) is read at the next stop riders can board, where its trips leave
    // (CIV-209 with CIV-224's stand-in): LA Metro 40's Division 13 layover reads as Patsaouras (every 30 in the evening,
    // not the far end's 15), LA Metro 105's Division 7 layover as the stop its trips and the others share.
    const drawn = drawnPatternStops().map(p => p.stopId);
    const floor = new Set<string>();
    for (const stopId of drawnStopsBeforeTerminal(drawn, dropOffOnlyStops)) {
      if (!readStop(stopId).boards) {
        const next = drawn.slice(drawn.indexOf(stopId) + 1, -1).find(s => readStop(s).boards);
        if (next) floor.add(next);
      } else if (new Set(stopMetricMap.get(stopId) ?? []).size < poolCount) floor.add(stopId);
    }
    return [...floor];
  };
  return servedByFewerTrips;
}

function makeFloorStops(ctx: RowLineContext, drawnPatternStops: DrawnPatternStops) {
  const { readStop } = ctx;
  // CIV-209: the stop that stands for a drawn stop in a worst-stop floor (null: none). A stop with no all-day reading
  // (stopReading's count) is left out, as before. One that counts in the floor (stopReading's countsInFloor: riders
  // board there and its departures are not bunched into one burst) stands for itself. A bunched stop is read at the next
  // stop that counts, where the floor reads that stop's value; otherwise it stands for itself, as today. A line with no
  // stop that counts, and the overnight period, keep today's rule. (Drop-off-only stops before the terminal are already
  // read at the next boarding stop by servedByFewerTrips.) Sparse stops with holes still count: leaving out every stop
  // without a map grade overstated service at thin tails (ART 45 to Rosslyn 45 -> 15, TARTA 18).
  const countsInFloor = (stopId: string): boolean => readStop(stopId).countsInFloor;
  const floorStop = (stopId: string, readable: (stopId: string) => boolean, overnight = false): string | null => {
    if (!readStop(stopId).hasReading) return null;
    if (overnight || countsInFloor(stopId)) return stopId;
    const drawn = drawnPatternStops().map(p => p.stopId);
    if (!drawn.some(countsInFloor)) return stopId;
    const next = drawn.slice(drawn.indexOf(stopId) + 1, -1).find(countsInFloor);
    return next != null && readable(next) ? next : stopId;
  };
  const floorStopsOf = (stopIds: readonly string[], readable: (stopId: string) => boolean, overnight = false): string[] =>
    [...new Set(stopIds.map(stopId => floorStop(stopId, readable, overnight)).filter((id): id is string => id != null))];
  return { floorStop, floorStopsOf };
}

function makeSettleTierOnStops(ctx: RowLineContext, tiers: PublishedTiers) {
  const { feature, day } = ctx;
  // The route tier is the worst stop grade along the drawn line, one method for the line and
  // its sections: phase 2 graded the shape's own trips at their origin only, so a line whose
  // evening gap widens downstream held 15 at the origin while 29 of its 34 stops graded 20
  // (cta J14 Saturday), and a four-trip shape every stop of which pools with the trunk stayed
  // infrequent. Stops without an all-day reading carry no grade, so a limited tail never
  // drags the line. Every mode (CIV-2025), only where the line has a headline: a limited line keeps its own tier.
  const settleTierOnStops = (drawnStopIds: readonly string[], lift?: { gradeOnWeekday: (stopId: string, weekday: { name: DayName; tripIds: Set<string> }) => string | null; otherWeekdays: () => Array<{ name: DayName; tripIds: Set<string> }> }, stretch?: ReadonlySet<string> | null): void => {
    const publishedStopTiers = tiers.current;
    if (!publishedStopTiers || feature.properties.headway == null
      || feature.properties.serviceClass === 'irregular' || feature.properties.tier === 'span') return;
    // CIV-4916: a full line drawn over its short turn is graded on the stretch both serve, as its headline is read: stops
    // past the short turn's end neither drag the tier down nor refuse a lift (cdta 1 Sunday read 60 from 00031 past it).
    const stopTiers = stretch ? Object.fromEntries(Object.entries(publishedStopTiers).filter(([id]) => stretch.has(id))) : publishedStopTiers;
    const current = feature.properties.tier as string;
    let worst: string | null = null;
    for (const tier of Object.values(stopTiers)) {
      if (worst == null || (TIER_RANK[tier] ?? 99) > (TIER_RANK[worst] ?? 99)) worst = tier;
    }
    if (worst == null) return;
    // Down: the worst graded stop decides (ungraded stops never drag).
    if ((TIER_RANK[worst] ?? 99) > (TIER_RANK[current] ?? 99)) { feature.properties.tier = worst; return; }
    // A Weekday lift needs the other weekdays' grades (#728); without a grader for them (the
    // thin-own-sample path, or no destination pool) there is no lift.
    if (day === 'Weekday' && !lift) return;
    // Up: only when every stop of the own pattern is graded (a drawn stop the pool serves too
    // thinly to grade refuses the lift, as #728 did) and, on Weekday, the other weekdays
    // agree, never past the headline.
    feature.properties.tier = liftTierOnDestinationPool({
      currentTier: current,
      headway: feature.properties.headway as number,
      day: day as DayType,
      drawnStopIds,
      gradeAt: (stopId, weekday) => (weekday ? (lift ? lift.gradeOnWeekday(stopId, weekday) : null) : stopTiers[stopId] ?? null),
      otherWeekdays: () => (lift ? lift.otherWeekdays() : []),
      tiers: TIER_MAXES,
    });
  };
  return settleTierOnStops;
}

/**
 * The row's line readers, built one named piece at a time. The drawn stops' every-gap grades (CIV-152) live here behind
 * setPublishedStopTiers, which the stop data publish calls, so the memoised terminalReadsSibling and settleTierOnStops
 * read the value it set.
 */
export function makeRowLineReaders(ctx: RowLineContext) {
  const tiers: PublishedTiers = { current: null };
  const terminalReadTimes = makeTerminalReadTimes(ctx);
  const drawnPatternStops = makeDrawnPatternStops(ctx);
  const servedByFewerTrips = makeServedByFewerTrips(ctx, drawnPatternStops);
  const { floorStop, floorStopsOf } = makeFloorStops(ctx, drawnPatternStops);
  const pooledHeadlineTimes = makePooledHeadlineTimes(ctx, { terminalReadTimes, drawnPatternStops, floorStop, servedByFewerTrips });
  const { terminalReadsSibling, settleStopIds } = makeTerminalReadsSibling(ctx, drawnPatternStops, tiers);
  const middayVariant = makeMiddayVariant(ctx);
  const lineRunsByDay = makeLineRunsByDay(ctx);
  const settleTierOnStops = makeSettleTierOnStops(ctx, tiers);
  return {
    terminalReadTimes, pooledHeadlineTimes, drawnPatternStops, terminalReadsSibling, settleStopIds, middayVariant,
    lineRunsByDay, servedByFewerTrips, floorStop, floorStopsOf, settleTierOnStops,
    setPublishedStopTiers: (stopTiers: Record<string, string>): void => { tiers.current = stopTiers; },
    getPublishedStopTiers: (): Record<string, string> | null => tiers.current,
  };
}

export type RowLineReaders = ReturnType<typeof makeRowLineReaders>;
