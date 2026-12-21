/**
 * The row's headline and tier (Steps 2-4 of processStopRow, CIV-4156): the line readers, now in rowLineReaders.ts (CIV-4260),
 * the stop-grade tier settle with the published stop grades it reads, the no-own-stop-values path and Step 4. Moved
 * out of process-core.ts with no change to any value.
 */
import { PERIOD_MINUTES as PERIODS, type HeadwayByPeriod, type HeadwayByPeriodMaxGap, type HeadwayByPeriodSustained } from '../shared/config.js';
import { computePeriodMaxGaps } from './headway/periods.js';
import { TIER_MAXES } from '../shared/rules/frequency.js';
import type { DayName, DayType } from '../types/gtfs.js';
import { hourReadingWithNextMorning, countDayDepartures, HEADLINE_WINDOWS, headwayToTierOn, isThinAllDayTerminalSample, isUnevenTwoGapMiddayTerminalSample, MIN_ALL_DAY_TERMINAL_DEPARTURES, TIER_RANK, keepingStartUpTrips } from './headway-utils.js';
import { boardableDrawnStops, type stopReading } from './drawnStops.js';
import { isNightRouteDirection, nextServiceDay, nightStartsBeforeWindow, overnightPeriodValues, overnightWindowTimes } from './overnightTerminal.js';
import { decideHeadline, liftTierOnDestinationPool, settleTier, terminalReading } from './routeGrading.js';
import { pooledTerminalHeadway, scopedTerminalHeadline, selectTerminalDepartureTimes } from './terminalReadings.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { publishStopData } from './stopDataPublish.js';
import type { computeRowStopValues } from './rowStopValues.js';
import type { StopDepIndex } from './stopDepartureIndex.js';
import type { chooseStopMap } from './stopMapChoice.js';
import type { RowLineContext, RowLineReaders } from './rowLineReaders.js';
import type { HeadlineStretch } from './featureDedupe.js';
export { makeRowLineReaders, type RowLineContext, type RowLineReaders } from './rowLineReaders.js';

type StopMapChoice = ReturnType<typeof chooseStopMap>;
type RowStopValues = ReturnType<typeof computeRowStopValues>;
type Weekday = { name: DayName; tripIds: Set<string> };

export interface RowHeadlineContext {
  lineReaders: RowLineReaders;
  feature: GeoJsonFeature;
  shortName: string;
  dirId: string;
  day: string;
  featureHeadsign: ReturnType<StopDepIndex['featureMetricHeadsign']>;
  featureRoute: { route_type?: string } | undefined;
  coverageStops: RowStopValues['coverageStops'];
  ownStopHw: RowStopValues['ownStopHw'];
  metricStopMap: Map<string, number[]>;
  stopMetricMap: Map<string, number[]>;
  featureBranchTripCount: Map<GeoJsonFeature, number>;
  shapeMap: StopMapChoice['shapeMap'];
  headsignMap: StopMapChoice['headsignMap'];
  stopMap: Map<string, number[]>;
  stopDepsByHeadsignGroup: StopDepIndex['stopDepsByHeadsignGroup'];
  headsignTripStarts: (key: string) => number[] | undefined;
  withheldOvernightFeatures: Set<GeoJsonFeature>;
  publishStopData: () => ReturnType<typeof publishStopData>;
  isMapless: boolean;
  allStopHw: RowStopValues['allStopHw'];
  allStopHwPlain: RowStopValues['allStopHwPlain'];
  allStopMiddayHwPlain: RowStopValues['allStopMiddayHwPlain'];
  ownFallbackHw: RowStopValues['ownFallbackHw'];
  dropOffOnlyStops: ReadonlySet<string>;
  readStop: (stopId: string) => ReturnType<typeof stopReading>;
  branchTerminalTimes: RowLineContext['branchTerminalTimes'];
  branchPoolTimesAt: (hsKey: string, shapeStopIds: readonly string[], stopId: string, fullOuterThird?: boolean, weekday?: Weekday, skippable?: ReadonlySet<string>) => number[];
  otherWeekdayPools: (hsKey: string) => Weekday[];
  nextMorningAt: (route: string, dirId: string | number, day: string, stopId: string, own: readonly number[], headsign?: string | null) => readonly number[];
  MIN_POOLED_TIER_DEPARTURES: number;
  /**
   * CIV-4916: on a full line drawn over a short turn, the short turn's last stop and its own headline and tier; the headline
   * reads only the drawn stops up to that stop.
   */
  headlineStretch?: HeadlineStretch;
  /** CIV-6483: another feature of the same route, direction, day and metric headsign exists (its patterns are not all this row's). */
  headsignHasSiblingFeature?: boolean;
}

/**
 * CIV-6483: the end-stop list of a time-limited row alone under its headsign is every trip of the headsign that reaches
 * the end stop. The branch pool keeps only trips serving two thirds of the drawn stops, so it drops patterns that reach
 * the same end by another road (SEPTA 115 weekday to Airport: 20 of 23 trips).
 */
export function wholeHeadsignList<T extends readonly number[]>(branchList: T | undefined, headsignAtEnd: T | undefined, limitedAlone: boolean): T | undefined {
  return limitedAlone && headsignAtEnd && headsignAtEnd.length > (branchList?.length ?? 0) ? headsignAtEnd : branchList;
}

/**
 * CIV-1069 / CIV-6483: whether a headsign's end-stop list is this row's own trips. A time-limited row alone under its
 * headsign owns every pattern of it (SEPTA 115 weekday to Airport: 23 trips over 5 patterns, 3 on the drawn shape); with a
 * sibling feature, more departures than the drawn shape makes at its end stop are the sibling's (SEPTA 98 weekday's 4-trip
 * Norristown variant), and a row that is not time-limited keeps the guard as it was.
 */
export function endStopListIsOwn(listLength: number, ownAtEnd: number | undefined, limitedAloneUnderHeadsign: boolean): boolean {
  return listLength > 0 && (ownAtEnd == null || listLength <= ownAtEnd || limitedAloneUnderHeadsign);
}

/**
 * Steps 2-4: publishes the stop data, then sets the row's headline and tier (the no-own-stop-values path, or Step 4).
 * Returns the drawn stops Step 5 reads, or null where processStopRow ends (no own stop values, or no stop data).
 */
export function applyRowHeadline(ctx: RowHeadlineContext): {
  onShape: NonNullable<ReturnType<typeof publishStopData>>['onShape'];
  /** CIV-4916: the line reader, held to the shared stretch on a full line drawn over a short turn, for Step 5. */
  servedByFewerTrips: RowLineReaders['servedByFewerTrips'];
} | null {
  const {
    lineReaders, feature, shortName, dirId, day, featureHeadsign, featureRoute, ownStopHw, metricStopMap,
    stopMetricMap, featureBranchTripCount, shapeMap, headsignMap, stopMap, stopDepsByHeadsignGroup, headsignTripStarts,
    withheldOvernightFeatures, publishStopData, isMapless, allStopHw, allStopHwPlain, allStopMiddayHwPlain, ownFallbackHw,
    dropOffOnlyStops, readStop, branchTerminalTimes, branchPoolTimesAt, otherWeekdayPools, nextMorningAt, MIN_POOLED_TIER_DEPARTURES,
  } = ctx;
  const { terminalReadTimes, pooledHeadlineTimes, settleStopIds, middayVariant, lineRunsByDay, floorStopsOf, settleTierOnStops } = lineReaders;
  // CIV-4916 (Ryan, 2026-12-11): "The headline wait is read on the stretch the full line and its short-turn version both
  // serve." On a full line drawn over a short turn (dedupe step 4b), every headline reader sees only the drawn stops up to
  // the short turn's last stop; the far-end stops keep their own stop values. TTC 305 weekday to Broadview Station: drawn
  // to stop 1759, read to the short turn's end (every 14, not the full line's own every 20).
  const stretchEndAt = ctx.headlineStretch ? ctx.coverageStops.findIndex(p => p.stopId === ctx.headlineStretch!.end) : -1;
  const stretch = stretchEndAt >= 0 ? new Set(ctx.coverageStops.slice(0, stretchEndAt + 1).map(p => p.stopId)) : null;
  // The headline starts from the short turn's own value and tier, as when it was drawn (OC Transpo 86 weekday to Antares:
  // the full line's own 151 from its few trips past the short turn's end, not the stretch's every 30).
  if (stretch) {
    feature.properties.headway = ctx.headlineStretch!.headway;
    feature.properties.tier = ctx.headlineStretch!.tier;
  }
  // CIV-4916: the tier is graded on the stops the short turn itself serves, short of its last stop (headlineStretch.stops
  // leaves it out). Its trips only arrive there, so on main it was left out of the lift as drop-off-only; a stop only the
  // full line makes is ungraded on the stretch. Neither may refuse the lift (rtcsnv 203 Saturday: 30, not infrequent,
  // with 1572 just before the short turn's end at 1571).
  const shortTurnStops = ctx.headlineStretch ? new Set(ctx.headlineStretch.stops) : null;
  const stretchGradedStops = (ids: string[]): string[] => stretch && shortTurnStops ? ids.filter(id => shortTurnStops.has(id)) : ids;
  const onStretch = <T extends { stopId: string }>(stops: readonly T[]): T[] => stretch ? stops.filter(p => stretch.has(p.stopId)) : [...stops];
  const coverageStops = onStretch(ctx.coverageStops);
  const drawnPatternStops = () => onStretch(lineReaders.drawnPatternStops());
  const servedByFewerTrips = (pool: Parameters<typeof lineReaders.servedByFewerTrips>[0]) =>
    lineReaders.servedByFewerTrips(pool).filter(stopId => !stretch || stretch.has(stopId));
  if (Object.keys(ownStopHw).length === 0) {
    // No stop gets a headway from this feature's own sample, so Step 4 below never runs and
    // the phase 2 value of the shape that won dedupe would stand. ttc 35A (Mount Dennis) is
    // drawn on shape 1122587, 4 trips 05:12-05:41: headline 12 and no period values for a
    // branch that runs about every 15 (79 trips at Mount Dennis, 6-22h median 15). Apply Step
    // 4's thin-terminal rule here: same guard, same scoped headline, tier only degrades.
    const terminalId = coverageStops.at(-1)?.stopId;
    let rescued = false;
    const limitedVariant = middayVariant(terminalId);
    if (!limitedVariant && feature.properties.serviceClass !== 'irregular' && feature.properties.tier !== 'span'
      && feature.properties.headway != null && terminalId != null
      && isThinAllDayTerminalSample(metricStopMap.get(terminalId) ?? [], featureBranchTripCount.get(feature) ?? 0)) {
      const scoped = terminalId
        ? scopedTerminalHeadline(
          featureHeadsign && coverageStops.length > 1
            ? branchTerminalTimes(`${shortName}::${dirId}::${day}::${featureHeadsign}`, coverageStops.map(p => p.stopId), terminalId)
            : selectTerminalDepartureTimes(shapeMap?.get(terminalId), headsignMap?.get(terminalId)),
          day as DayType,
          featureRoute?.route_type ?? '',
        )
        : null;
      if (scoped) {
        feature.properties.headway = scoped.headway;
        const newTier = headwayToTierOn(scoped.headway, TIER_MAXES);
        if ((TIER_RANK[newTier] ?? -1) > (TIER_RANK[feature.properties.tier as string] ?? -1)) {
          feature.properties.tier = newTier;
        }
        rescued = true;
      }
    }
    // #896: a night route drawn on a minor pattern read its overnight values from that pattern's
    // trips alone (ttc 337 to Steeles on Saturday: a short turn at 04:42, 05:05 and 05:28), so
    // service every 30 read as a 162-minute gap. Read the overnight period from every trip to the
    // destination, carried into the next day's early trips (below).
    // Night routes only: no stop of the route direction has a departure between 09:00 and 19:00
    // that day (ttc 337, actransit 801), and it runs at night (a departure from 23:00 or past
    // 24:00), so a morning-only route is not one. A daytime route's thin shape (an
    // evening variant, an early-morning short turn) keeps its own overnight values.
    const stopTimes = [...stopMap.values()];
    // An early departure counts only as the tail of the night: the direction also runs from 23:00
    // that day, or the departure is written past 24:00 (a 03:45 morning start is not a night).
    const nightRoute = isNightRouteDirection(stopTimes);
    const nextDay = nextServiceDay(day as DayType);
    const nextDayMap = nextDay && featureHeadsign ? stopDepsByHeadsignGroup.get(`${shortName}::${dirId}::${nextDay}::${featureHeadsign}`) : undefined;
    // Every trip to the destination at its own first stop (ttc 304 Saturday: patterns ending at
    // different terminal stops), never better than the best single stop of the drawn line except
    // its last (two branches' trips counted at different first stops, or one bus counted on both
    // trips of a chained run, would otherwise add up to service no stop gets).
    const tripStarts = featureHeadsign ? headsignTripStarts(`${shortName}::${dirId}::${day}::${featureHeadsign}`) : undefined;
    const readOvernight = (): ReturnType<typeof overnightPeriodValues> | null => {
      if (!(nightRoute && headsignMap && tripStarts && tripStarts.length > 0)) return null;
      const nextStarts = nextDay ? headsignTripStarts(`${shortName}::${dirId}::${nextDay}::${featureHeadsign}`) : undefined;
      const fromStarts = overnightPeriodValues(overnightWindowTimes(tripStarts, nextStarts));
      // #1121: when the night's trips leave before 26:00, a stop's later first bus is the ride there, not a gap.
      const startedUpstream = nightStartsBeforeWindow(tripStarts);
      let best: ReturnType<typeof overnightPeriodValues> | null = null;
      // The drawn line's last stop is where its trips arrive, not leave.
      for (const { stopId } of coverageStops.length > 1 ? coverageStops.slice(0, -1) : coverageStops) {
        const own = headsignMap.get(stopId);
        if (!own || own.length === 0) continue;
        const values = overnightPeriodValues(overnightWindowTimes(own, nextDayMap ? (nextDayMap.get(stopId) ?? []) : undefined), startedUpstream);
        if (values.coverage == null) continue;
        if (!best || best.coverage == null || values.coverage < best.coverage
          || (values.coverage === best.coverage && (values.headway ?? values.withheld ?? Infinity) < (best.headway ?? best.withheld ?? Infinity))) best = values;
      }
      // Never better than one stop gets: a value the best stop cannot read (fewer than three
      // overnight departures there) is not published from the trip starts either.
      const worse = (x: number | null, y: number | null | undefined) => (x == null || y == null ? null : Math.max(x, y));
      // #897: the worse of the two values, withheld when it is a sparse window's.
      const startsH = fromStarts.headway ?? fromStarts.withheld, bestH = best?.headway ?? best?.withheld ?? null;
      const worseH = worse(startsH, bestH);
      const worseSparse = worseH != null && (worseH === startsH ? fromStarts.headway == null : best?.headway == null);
      return best == null ? null : {
        headway: worseSparse ? null : worseH,
        withheld: worseSparse ? worseH : null,
        coverage: worse(fromStarts.coverage, best.coverage),
        maxGap: worse(fromStarts.maxGap, best.maxGap),
        sustained: fromStarts.sustained === false || best.sustained === false ? false : fromStarts.sustained,
      };
    };
    const overnight = readOvernight();
    // CIV-1764: the night-only headline floor below reads Overnight as before the start-up rule, so the rule never
    // makes a headline faster (TTC 320 Saturday to Eglinton: no Overnight figure now, and without the floor its
    // short turn's phase 2 value of 8 stood in place of the 12 it had).
    const overnightForFloor = keepingStartUpTrips(readOvernight);
    if (overnight) {
      feature.properties.headwayByPeriod = { ...(feature.properties.headwayByPeriod as HeadwayByPeriod), overnight: overnight.headway };
      // #961: the night-route path (#896) skips the period loop below, so mark a withheld row here.
      if (overnight.headway == null && overnight.withheld != null) withheldOvernightFeatures.add(feature);
      feature.properties.periodCoverageHeadway = { ...(feature.properties.periodCoverageHeadway as HeadwayByPeriod), overnight: overnight.coverage };
      feature.properties.maxGapByPeriod = { ...(feature.properties.maxGapByPeriod as HeadwayByPeriodMaxGap), overnight: overnight.maxGap };
      const sustained = { ...(feature.properties.headwayByPeriodSustained as HeadwayByPeriodSustained) };
      if ((overnight.headway ?? overnight.withheld) != null) sustained.overnight = overnight.sustained; else delete sustained.overnight;
      feature.properties.headwayByPeriodSustained = sustained;
    }
    if (overnightForFloor) {
      // The headline of a night-only line is never better than its overnight reading: phase 2
      // read 337 Saturday's three-trip short turn as every 23, against every 30 all night.
      // Only when the rescue above did not run; the tier only degrades.
      const headline = feature.properties.headway as number | null;
      // Only a line with no evening service either (no departure 09:00-23:00): Marin 30 on
      // Saturday runs every 30 from 20:30 to 02:00, and its overnight gap to the Sunday 05:30 trip
      // is not its headline.
      const overnightOnly = ![...stopMap.values()].some(times => times.some(t => t >= PERIODS.midday.start && t < PERIODS.late.start));
      // A withheld sparse value (#897) still floors it: the period shows no value, the headline
      // keeps the floor it had.
      const overnightFloor = overnightForFloor.headway ?? overnightForFloor.withheld;
      if (overnightOnly && !rescued && !limitedVariant && headline != null && overnightFloor != null && overnightFloor > headline) {
        feature.properties.headway = overnightFloor;
        const newTier = headwayToTierOn(overnightFloor, TIER_MAXES);
        if ((TIER_RANK[newTier] ?? -1) > (TIER_RANK[feature.properties.tier as string] ?? -1)) feature.properties.tier = newTier;
      }
    }
    // Pooled stop values can still describe the stops the thin shape serves (#690).
    publishStopData();
    // Without a rescue the phase 2 value of a two- or three-trip shape would stand as the
    // headline (cta J14 Saturday: a 32-stop shape run by two trips past a trunk every 10 read
    // 455). On a daytime line the headline is the worst pooled reading among the drawn stops
    // that have one, and a line with none is limited (CIV-150).
    if (limitedVariant) {
      feature.properties.headway = null;
    } else if (!rescued && !isMapless && lineRunsByDay()
      && feature.properties.serviceClass !== 'irregular' && feature.properties.tier !== 'span') {
      // Whether the line has a reading at all stays the count; which stops set its value is floorStop (CIV-209).
      const reading = drawnPatternStops().filter(p => readStop(p.stopId).hasReading);
      const vals = floorStopsOf(reading.map(p => p.stopId), id => allStopHw[id] != null).map(stopId => allStopHw[stopId]).filter((v): v is number => v != null);
      if (vals.length) {
        const headway = Math.max(...vals);
        feature.properties.headway = headway;
        const newTier = headwayToTierOn(headway, TIER_MAXES);
        if ((TIER_RANK[newTier] ?? -1) > (TIER_RANK[feature.properties.tier as string] ?? -1)) feature.properties.tier = newTier;
      } else if (!reading.length) {
        feature.properties.headway = null;
      }
      // Stops with a reading but no published value (saint-john 12: six trips whose all-day
      // sample rejects its 4-hour holes) keep phase 2's own headline.
    }
    settleTierOnStops(stretchGradedStops(settleStopIds(boardableDrawnStops(coverageStops.map(p => p.stopId), dropOffOnlyStops))), undefined, stretch);
    // #1769/#1770 (CIV-2227 option 1): Step 4 never runs for this row, so its counts would stay those of its own list,
    // which a time-limited row keeps only inside the grading window (Kingston 22 "First Canada": 5 of its 8 weekday
    // trips; the 6:34, 23:02 and 23:38 were dropped). Count the whole day from its end-stop list, the one Step 4 reads.
    if (terminalId != null) {
      const branchList = featureHeadsign && coverageStops.length > 1
        ? branchTerminalTimes(`${shortName}::${dirId}::${day}::${featureHeadsign}`, coverageStops.map(p => p.stopId), terminalId)
        : selectTerminalDepartureTimes(shapeMap?.get(terminalId), headsignMap?.get(terminalId));
      const limitedAlone = feature.properties.serviceClass === 'time-limited' && ctx.headsignHasSiblingFeature === false;
      const endStopList = wholeHeadsignList(branchList, headsignMap?.get(terminalId), limitedAlone);
      // Only where the list is this row's own trips: a headsign's end-stop list can also hold the trips of its other
      // patterns (SEPTA 98 weekday's 4-trip Norristown variant read the main pattern's 2 an hour, so it lost its
      // noOwnServiceByPeriod and showed "every 30" beside its own 6-hour gap, CIV-1069). More departures than the row's
      // own shape makes at its end stop are someone else's.
      const ownAtEnd = shapeMap?.get(terminalId)?.length;
      if (endStopList && endStopListIsOwn(endStopList.length, ownAtEnd, limitedAlone)) {
        // CIV-3934: the bars and the last trip run on into the next morning's night trips; the day total stays the day's own.
        const night = hourReadingWithNextMorning(endStopList, nextMorningAt(shortName, dirId, day, terminalId, endStopList, featureHeadsign));
        feature.properties.departuresByHour = night.byHour;
        feature.properties.departuresInDay = countDayDepartures(endStopList);
        feature.properties.departureSpan = night.span;
        // CIV-6483: the period gaps come from the same trips as the day's count, never the drawn shape's own few
        // (SEPTA 98 weekday's 4-trip variant read "every 30" beside its own 161-minute gap). The overnight reading stays.
        // Only where the list was newly accepted; elsewhere the row's own reading stands.
        if (ownAtEnd != null && endStopList.length > ownAtEnd) {
          const ownGaps = feature.properties.maxGapByPeriod as HeadwayByPeriodMaxGap | undefined;
          feature.properties.maxGapByPeriod = { ...computePeriodMaxGaps([...endStopList]), ...(ownGaps && 'overnight' in ownGaps ? { overnight: ownGaps.overnight } : {}) };
        }
      }
    }
    return null;
  }

  const published = publishStopData();
  if (!published) return null;
  const { stopHeadways } = published;
  const onShape = onStretch(published.onShape);


  // Step 4: override feature headway + tier using the terminal stop's headway.
  // "to Niagara Falls GO every 15 min" is wrong — that's trunk frequency, not branch frequency.
  // Only trips that reach the terminal stop contribute to its headway, so it correctly reflects
  // how often service actually goes there. Falls back to all-stop median if terminal has no data.
  //
  // Headline period uses trip-dispatch midday when that's denser than times-at-terminus-in-window:
  // long trip runtimes drop late-midday departures from the terminal clock window (GO 94).
  if (feature.properties.serviceClass !== 'irregular' && feature.properties.tier !== 'span') {
    const terminalId = onShape[onShape.length - 1]?.stopId;
    // The headline reads the own pattern at the terminal (allStopHw may hold a pooled value
    // there, #690) or the qualifying destination pool.
    const ownTerminalTimes = terminalReadTimes(terminalId) ?? [];
    const headlinePool = pooledHeadlineTimes(terminalId);
    const hwVals = onShape.map(({ stopId }) => ownStopHw[stopId]).filter((v): v is number => v != null).sort((a, b) => a - b);
    // Step 4.1 (routeGrading.ts): the terminal's value, from the pool or the own pattern.
    const { ownTerminalMiddayHw, terminalHw, terminalMiddayHw, allStopMedian, poolUsed, terminalComputedHw } = terminalReading({ terminalId, ownTerminalTimes, pool: headlinePool, ownStopHwsSorted: hwVals });

    // If the terminal stop is shared, the combined terminal headway might be lower (better)
    // than the branch-specific headway. Do not override with the combined headway in that case.
    // Only override/degrade to the terminal headway if it is less frequent (higher) than branch
    // headway — unless branchHw itself is too thinly sampled to trust (issue #263: a sparse
    // branch's own median can be noisy/stale, wrongly blocking a real improvement), or unless
    // there's no genuine branch here to protect in the first place (issue #263 follow-up: a
    // flat route has no trunk/branch split, so branchHw vs. terminalComputedHw is just two
    // statistics of one uniform service, not a real protection scenario).
    const branchHw = feature.properties.headway as number | null;
    const branchTripCount = featureBranchTripCount.get(feature) ?? 0;
    // A terminal value from the all-day fallback window on fewer than four departures is a
    // two-gap mean, not a headway: keep the phase 2 branch value (metrolink Riverside, #733).
    const thinTerminalSample = branchHw != null
      && ownTerminalMiddayHw == null
      && terminalHw != null
      && isThinAllDayTerminalSample(metricStopMap.get(terminalId!) ?? [], branchTripCount);
    // That branch value can itself rest on a thin shape that won feature dedupe: ttc 35B
    // (Mount Dennis via Hullmar) is drawn on shape 1122586, 5 trips 05:03-05:44 whose own
    // median (10) over-claims a branch that runs about every 15 (6-22h at Mount Dennis, 77
    // trips). When the branch-scoped terminal sample Step 5 reads (the headsign's departures
    // at this terminal) has daytime service of its own (midday or PM peak), read the same
    // all-day window on it instead, and its tier (see scopedTerminalHeadline). Without
    // daytime service the branch value stands, so a night route's early-morning trips never
    // become its headline (ttc 329 and 334 Sunday would go from 30 to 20 and 23).
    const scoped = thinTerminalSample
      ? scopedTerminalHeadline(
        featureHeadsign && coverageStops.length > 1
          ? branchTerminalTimes(`${shortName}::${dirId}::${day}::${featureHeadsign}`, coverageStops.map(p => p.stopId), terminalId!)
          : selectTerminalDepartureTimes(shapeMap?.get(terminalId!), headsignMap?.get(terminalId!)),
        day as DayType,
        featureRoute?.route_type ?? '',
      )
      : null;
    // The branch decision runs on plain medians (resolveTerminalHeadline, #772).
    const plainStopHws = Object.keys(stopHeadways).map(id => allStopHwPlain[id]).filter((v): v is number => v != null).sort((a, b) => a - b);
    const plainMid = Math.floor(plainStopHws.length / 2);
    const plainAllStopMedian = plainStopHws.length === 0 ? allStopMedian
      : plainStopHws.length % 2 === 0 ? Math.round((plainStopHws[plainMid - 1] + plainStopHws[plainMid]) / 2) : plainStopHws[plainMid];
    const plainTerminalComputedHw = (terminalId ? allStopMiddayHwPlain[terminalId] ?? allStopHwPlain[terminalId] : undefined)
      ?? plainAllStopMedian;
    const plainNonTerminalStopHws = onShape.slice(0, -1)
      .map(({ stopId }) => allStopHwPlain[stopId])
      .filter((v): v is number => v != null);
    // #771: the drawn stops some pooled variants skip (MTA Silver to Curtis Bay: the Morgan
    // State stops before the Hopkins short trips join run every 40 in the evening against 20
    // combined), read where #690 pools them; the terminal itself is read from the pool already
    // (freedom M to Pittsburgh: the drawn variant's own terminal is a stop 3 of 10 trips end at).
    // A drawn stop has a real all-day reading when its list passes the same rule as the
    // segments and the thin-shape rescue (scopedTerminalHeadline: a daytime window of three
    // departures, four over 6-22h, spread past a burst). A stop without one is drawn limited
    // and left out of the headline (CIV-150: cta J14 Saturday read 455 from a two-trip tail
    // under segments every 10; nine lines read no headline at all for one such stop).
    const worstDrawnStopHw = (): number | undefined => {
      const readable = (id: string) => !ownFallbackHw.has(id) && allStopHw[id] != null;
      const vals = floorStopsOf(servedByFewerTrips(headlinePool), readable)
        .filter(stopId => !ownFallbackHw.has(stopId))
        .map(stopId => allStopHw[stopId])
        .filter((v): v is number => v != null);
      return vals.length ? Math.max(...vals) : undefined;
    };
    // No drawn stop with a real all-day reading, the terminal included: the line is limited and
    // has no all-day headline (translink 6727 weekday, pace 807 weekday read 227 and 321 from a
    // terminal's sparse all-day fallback while every segment was limited).
    const readingStops = isMapless ? [] : drawnPatternStops().filter(p => readStop(p.stopId).hasReading);
    const terminalHasReading = !terminalId || readStop(terminalId).hasReading;
    // The own pattern's terminal sample is sparse when it has fewer than
    // MIN_ALL_DAY_TERMINAL_DEPARTURES daytime departures, or fewer than
    // MIN_POOLED_TIER_DEPARTURES while the pooled list at that stop holds at least twice as
    // many (cta J14 Saturday to Madison & Jefferson: four trips on a 32-stop shape, terminal
    // pooled every 10, own departures read 455). A real branch (ttc 38 from Rouge Hill, 81
    // own departures against a terminal pooled every 7) is not sparse and keeps #772's rule.
    const ownTerminalDaytime = terminalId ? new Set([...(metricStopMap.get(terminalId) ?? [])].filter(t => t >= HEADLINE_WINDOWS.allDay.start && t <= HEADLINE_WINDOWS.allDay.end)).size : 0;
    const mergedTerminalDaytime = terminalId ? new Set([...(stopMetricMap.get(terminalId) ?? [])].filter(t => t >= HEADLINE_WINDOWS.allDay.start && t <= HEADLINE_WINDOWS.allDay.end)).size : 0;
    const ownTerminalHasReading = !terminalId || (ownTerminalDaytime >= MIN_ALL_DAY_TERMINAL_DEPARTURES
      && !(ownTerminalDaytime < MIN_POOLED_TIER_DEPARTURES && mergedTerminalDaytime >= 2 * ownTerminalDaytime));
    const lineHasReading = isMapless || !terminalId || !lineRunsByDay() || poolUsed || scoped != null
      || terminalHasReading || readingStops.length > 0;
    // A sparse own terminal on a line whose drawn stops have pooled readings: the headline is
    // the worst reading among those stops, never the sparse own value (455), unless the pool or
    // the thin-shape rescue already speaks for the terminal.
    const worstReadingStop = (): number | undefined => {
      // CIV-209: only stops that count (floorStop) set the worst reading; whether the line or its terminal has a
      // reading at all (readingStops, terminalHasReading) stays the count, so no line loses its headline here.
      const vals = floorStopsOf(readingStops.map(p => p.stopId), id => allStopHw[id] != null).map(stopId => allStopHw[stopId]).filter((v): v is number => v != null);
      return vals.length ? Math.max(...vals) : undefined;
    };
    // Step 4.2 and 4.3 (routeGrading.ts): the headline, then the tier it supports.
    // A midday value read off three uneven departures is a two-gap mean (wsf 131 Anacortes,
    // 205 and 100 read 153): keep the phase 2 branch value, as for a thin all-day sample (#745),
    // unless a gap is a midday hole that value would hide (#833).
    const unevenMiddayTerminal = !poolUsed
      && branchHw != null
      && terminalMiddayHw != null
      && isUnevenTwoGapMiddayTerminalSample(metricStopMap.get(terminalId!) ?? [], branchTripCount, branchHw);
    const headway = !lineHasReading || middayVariant(terminalId) ? null
      : ((!terminalHasReading || !ownTerminalHasReading) && !poolUsed && scoped == null && lineRunsByDay() && worstReadingStop() != null) ? worstReadingStop()!
      : decideHeadline({
      unevenMiddayTerminal,
      branchHw,
      branchTripCount,
      terminalComputedHw,
      hasPool: poolUsed,
      thinTerminalSample,
      scoped,
      worstDrawnStopHw: poolUsed ? worstDrawnStopHw() : undefined,
      plainTerminalComputedHw,
      plainNonTerminalStopHws,
      pooledPlainTerminalHw: pooledTerminalHeadway(terminalId ? headsignMap?.get(terminalId) : undefined),
    });
    feature.properties.headway = headway;
    feature.properties.tier = settleTier(feature.properties.tier as string, headway, scoped, TIER_MAXES);
    // #728: the tier is phase 2's every-gap grade of the one shape that won dedupe, while the
    // period values below read the whole destination at the terminal. A shape that covers part
    // of the day or has one hole is graded 60 or infrequent beside periods of 8-20 (Brampton 7
    // Kennedy South: the 7 shape has one 38-minute evening gap, the destination runs every 8). When the
    // destination's branch-scoped pool (the headsign's trips serving at least two thirds of
    // the drawn stops and every stop of the last third) has more unique departures at the
    // terminal than the shape and at least MIN_POOLED_TIER_DEPARTURES, grade that pool with
    // the same every-gap rule over the same window at every drawn stop (the same trips can
    // leave a longer gap at an earlier stop: guelph 19 Sunday, 31 minutes at one outer stop
    // against 25 at the terminal) and take the worst grade, never past what the headline
    // supports. A drawn stop at which the pool has no all-day grade (too few daytime departures,
    // or a daytime hole among the trips that serve it: the first stop of septa 2 Johnston, where
    // 50 of the 61 pool trips start and leave a 96-minute evening hole the other 11 fill further
    // in; rtcsnv 110 Eastern Northbound, a 121-minute hole at the first stop) refuses the lift:
    // the lifted tier would overstate that stop. Unique times only: phase 1 drops duplicate departures, and a
    // zero-minute gap would loosen the allowance (wsf 73: 161 trips, 23 distinct times).
    // Irregular lines are left alone; nothing here changes a headway.
    if (featureHeadsign && coverageStops.length > 1 && terminalId
      && feature.properties.serviceClass !== 'irregular' && feature.properties.tier !== 'span' && headway != null) {
      const hsKey = `${shortName}::${dirId}::${day}::${featureHeadsign}`;
      const drawnIds = coverageStops.map(p => p.stopId);
      const shapeTerminalDepartures = new Set(shapeMap?.get(terminalId) ?? []).size;
      const poolDepartures = new Set(branchPoolTimesAt(hsKey, drawnIds, terminalId, true)).size;
      if (poolDepartures >= MIN_POOLED_TIER_DEPARTURES && poolDepartures > shapeTerminalDepartures) {
        // Step 4.4 (routeGrading.ts): the pool's worst every-gap grade over the drawn stops and
        // the other weekdays, never past the headline.
        feature.properties.tier = liftTierOnDestinationPool({
          currentTier: feature.properties.tier as string,
          headway,
          day: day as DayType,
          drawnStopIds: drawnIds,
          gradeAt: (stopId, weekday) => scopedTerminalHeadline(branchPoolTimesAt(hsKey, drawnIds, stopId, true, weekday), day as DayType, featureRoute?.route_type ?? '')?.tier ?? null,
          otherWeekdays: () => otherWeekdayPools(hsKey),
          tiers: TIER_MAXES,
        });
      }
    }
    // An ungraded drawn stop refuses the lift, so drop-off-only stops (ungraded by design,
    // #879) are left out of the list the lift walks; the pool's stop scope keeps them.
    settleTierOnStops(stretchGradedStops(settleStopIds(boardableDrawnStops(coverageStops.map(p => p.stopId), dropOffOnlyStops))), featureHeadsign && coverageStops.length > 1 ? (() => {
      const hsKey = `${shortName}::${dirId}::${day}::${featureHeadsign}`;
      const drawnIds = coverageStops.map(p => p.stopId);
      return {
        gradeOnWeekday: (stopId: string, weekday: { name: DayName; tripIds: Set<string> }) =>
          scopedTerminalHeadline(branchPoolTimesAt(hsKey, drawnIds, stopId, true, weekday), day as DayType, featureRoute?.route_type ?? '')?.tier ?? null,
        otherWeekdays: () => otherWeekdayPools(hsKey),
      };
    })() : undefined, stretch);
    // Minimum stop headway — the best frequency available anywhere on this route.
    // Used by passesRouteFilter so routes with high-frequency sections aren't excluded
    // even when the terminal headway doesn't meet the active threshold (pairs with AI-97 clipping).
    feature.properties.minStopHeadway = hwVals[0] ?? Object.values(stopHeadways).sort((a, b) => a - b)[0];
  }
  return { onShape, servedByFewerTrips };
}
