import {
    AnalysisResult,
    RawRouteDepartures,
    AnalysisCriteria,
    DayType,
    DayName,
    WEEKDAYS,
    DAY_TO_TYPE,
} from '../types/gtfs';
import { computePeriodHeadways, TIER_RANK } from './headway-utils';
import { DEFAULT_CRITERIA } from './defaults';
import { PERIOD_KEYS, TIME_PERIODS } from '../shared/config.js';
import { isPartWeekDirection } from './tripsLeavingPeriods.js';
import { publicTierOf, MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';
import { isRailLikeRoute } from '../shared/modes.js';
import { totalDepartures } from '../shared/combinedService.js';
import { forCrossMidnightWindow } from './headway-utils';
import { determineTierWithEdgeGapAllowance, determineTierWithEdgeGapAllowanceDetail, type TierDeterminer } from '../shared/tierDeterminer';
import { ALL_DAY_MIN_COVERAGE, BURST_MAX_SPAN_MINUTES, BURST_SIBLING_WINDOW_MINUTES, MIN_PEAK_BLOCK_DEPARTURES, peakBlockHoldsTier } from './scheduleShapeRules';
import { computeHeadwayStats, computeResourceStats } from './headwayStats';
import { representativeRollupEntry, representativeWeekdayIndex, sameTripHours } from './representativeWeekday';
import type { PartWeekRunDays } from './weekdayRunDays.js';
import { previousNightTailDays } from './previousNightTail';

/**
 * Phase 2: Apply analysis criteria to raw departure data.
 *
 * Filters departures to each day type's time window, classifies into tiers,
 * then rolls up individual days into Weekday/Saturday/Sunday summaries.
 * Weekday rollup uses the WORST tier across Mon–Fri.
 */
export function applyAnalysisCriteria(
    rawData: RawRouteDepartures[],
    criteria: AnalysisCriteria = DEFAULT_CRITERIA,
    tierDeterminer: TierDeterminer = determineTierWithEdgeGapAllowance,
    /**
     * Weekdays with service per route_id::dir across all of its patterns (#710). When omitted,
     * counted from rawData: the distinct weekdays any of the route direction's patterns appear on.
     * Either way, a weekday whose only service is the previous night's tail must not count (#718).
     */
    weekdayServiceDays?: ReadonlyMap<string, number>,
    /**
     * Whether other drawn shapes already cover a shape's road (#732). A burst or stray-trip pattern
     * is demoted to irregular only when this holds for its regular siblings' shapes. When omitted
     * (scripts and tests without geometry), nothing counts as covered and nothing is demoted.
     */
    isShapeCovered: (shapeId: string | undefined, coveringShapeIds: string[]) => boolean = () => false,
    /**
     * CIV-6368: the weekdays each route_id::dir runs on most weeks (weekdayRunDaysByRouteDir), for the label. When
     * omitted (scripts and tests), the read week's own days are named where they agree with the part-week count.
     */
    weekdayRunDays?: ReadonlyMap<string, PartWeekRunDays>,
): AnalysisResult[] {
    const tailDays = previousNightTailDays(rawData);
    const rawWeekdays = new Map<string, Set<DayName>>();
    for (const raw of rawData) {
        if (!(WEEKDAYS as readonly DayName[]).includes(raw.day)) continue;
        // A weekday that only carries the previous night's tail is not a service day (#718).
        if (tailDays.has(`${raw.route}::${raw.dir}::${raw.day}`)) continue;
        const key = `${raw.route}::${raw.dir}`;
        rawWeekdays.set(key, (rawWeekdays.get(key) ?? new Set<DayName>()).add(raw.day));
    }
    const routeDirWeekdays = (route: string, dir: string): number =>
        weekdayServiceDays?.get(`${route}::${dir}`) ?? rawWeekdays.get(`${route}::${dir}`)?.size ?? 0;
    // Departures per route direction and day across all its patterns (#720 few-trips rule).
    const routeDirDayDepartures = new Map<string, number>();
    for (const r of rawData) {
        const k = `${r.route}::${r.dir}::${r.day}`;
        routeDirDayDepartures.set(k, (routeDirDayDepartures.get(k) ?? 0) + r.departureTimes.length);
    }
    const perDayResults = new Map<string, { dayType: DayType; day: DayName; result: AnalysisResult; rawTimes: number[] }>();
    // Route directions (per day) that run a regular all-day pattern, and the time-limited bursts
    // that may be variants of them (#732).
    const regularTimesByRouteDirDay = new Map<string, { times: number[]; shapeId?: string }[]>();
    const burstResults: { key: string; span: [number, number]; result: AnalysisResult }[] = [];
    const demotedBursts = new Set<AnalysisResult>();
    const routeDaysWithRegularService = new Map<string, string[]>();
    const fallbackStrays: { key: string; result: AnalysisResult }[] = [];

    for (const raw of rawData) {
        const dayType = DAY_TO_TYPE[raw.day];
        const dayConfig = criteria.dayTypes[dayType];
        if (!dayConfig) continue;

        const { start, end } = dayConfig.timeWindow;
        let windowedTimes = raw.departureTimes.filter(t => t >= start && t <= end);
        let isOvernightFallback = false;
        if (windowedTimes.length < 2) {
            // Entirely outside the daytime analysis window -- e.g. TTC Blue Night, whose service
            // runs ~1:30-5:30am with zero departures in the 07:00-22:00 window (#313). Without
            // this, such a route is silently dropped from the output entirely, not just missing
            // a flag. Fall back to the full raw departure list so genuinely overnight-only
            // service still gets a real tier/headway instead of vanishing. Only fires when the
            // daytime window produced <2 trips, so this can never affect a route that already
            // works today -- purely additive.
            const allTimes = [...raw.departureTimes].sort((a, b) => a - b);
            if (allTimes.length === 0) continue;
            // #720: a pattern with one departure that day has no headway, but it is service: it
            // is drawn as one-off (irregular, span), hidden by default by the one-off switch,
            // instead of vanishing (TARC 99, a UPS shift shuttle whose four shapes each run once
            // a day). Two or more keep the overnight fallback below.
            if (allTimes.length === 1) {
                windowedTimes = allTimes;
                isOvernightFallback = allTimes[0] < start || allTimes[0] > end;
            } else {
                windowedTimes = allTimes;
                isOvernightFallback = true;
            }
        }

        // CIV-2025 (Ryan, 2026-11-21, DECISIONS): a train's grade and class read the whole period, as a bus's do; the rail
        // midday window (09:30-14:30) is gone. `railLike` stays on the result as a label for audits only.
        const isRail = raw.railLike ?? isRailLikeRoute({ routeType: raw.routeType });
        const analysisWindow = windowedTimes;
        const analysisWindowMins = end - start;

        const analysisGaps: number[] = [];
        for (let i = 1; i < analysisWindow.length; i++) {
            analysisGaps.push(analysisWindow[i] - analysisWindow[i - 1]);
        }

        const spanMins = analysisWindow[analysisWindow.length - 1] - analysisWindow[0];
        const tiers = dayConfig.tiers;
        // Routes that don't provide sustained all-day service — classify as span:
        // - trips compressed into ≤90 minutes (school runs, shuttle bursts)
        // - active span covers <40% of the analysis window (rush-hour-only, e.g. GO Milton)
        // The coverage term has no meaning for the overnight fallback -- there's no fixed
        // "window" a genuinely overnight-only route's span should be compared against (a tight
        // 2-5am owl route would otherwise get misclassified as span the same way it was
        // missing entirely before this fix). Rely on the ≤90min burst check alone there.
        const coverage = analysisWindowMins > 0 ? spanMins / analysisWindowMins : 0;
        const periodTripCounts = Object.fromEntries(
            TIME_PERIODS.map(({ key, startHour, endHour }) => [
                key,
                windowedTimes.filter(time => time >= startHour * 60 && time < endHour * 60).length,
            ]),
        ) as Record<string, number>;
        // Two separate rush-hour blocks can span most of the clock even though the route has no
        // useful midday service (e.g. TTC 986). The first-to-last-departure coverage check misses
        // that interior gap, so treat repeated peak service without repeated midday/evening service
        // as genuinely irregular. A single stray trip outside the peaks does not make the route
        // regular; evening-only routes with repeated departures remain time-limited.
        const hasRepeatedPeakService = periodTripCounts.amPeak >= 3 || periodTripCounts.pmPeak >= 3;
        const hasRepeatedOffPeakService = periodTripCounts.midday >= 3 || periodTripCounts.evening >= 3;
        const isSplitPeakService = !isOvernightFallback && hasRepeatedPeakService && !hasRepeatedOffPeakService;
        // #1254: the same test with the rush hours counted from the raw departures, as the blocks below are. The analysis
        // window opens at 07:00, so an AM block that starts at 06:00 (OC Transpo 275: 06:04 to 08:16, four of six trips before
        // 07:00) read as two trips and the pattern as one-off. Only ever an upgrade: it applies below only to a pattern the
        // windowed counts leave one-off, and only when its blocks hold a tier.
        const rawPeakCount = (startHour: number, endHour: number) => new Set(raw.departureTimes.filter(t => t >= startHour * 60 && t < endHour * 60)).size;
        const rawRepeatedPeak = TIME_PERIODS.some(({ key, startHour, endHour }) => (key === 'amPeak' || key === 'pmPeak') && rawPeakCount(startHour, endHour) >= 3);
        const earlySplitPeak = !isOvernightFallback && !isSplitPeakService && rawRepeatedPeak && !hasRepeatedOffPeakService;
        // #720: rush-hour-only service with a steady schedule is limited (time-limited), like
        // evening-only service, not one-off: SF Muni 8BX runs every 8 from 06:32 to 09:04. Each
        // rush-hour block with three or more departures must hold a tier of its own, read by the
        // same tier rule as the whole pattern; the block reading worst is the tier, since riders in
        // that block get no better. A block holds its tier only with at least four departures over
        // at least an hour, and at least two cycles of that tier (peakBlockHoldsTier): three trips
        // at 07:00, 07:15 and 07:30 are not a timetable every 15, and a school's buses at the bell
        // (Edmonton 678: 15:41, 15:42, 15:43, 15:53) are not one every 1. A block of one or two
        // trips is left out; any block of three or more that holds no tier leaves the whole
        // pattern one-off as before (this understates a route with one steady block beside one
        // burst, by design).
        const peakBlockTiers = isSplitPeakService || earlySplitPeak
            ? TIME_PERIODS.filter(({ key }) => key === 'amPeak' || key === 'pmPeak')
                // The whole rush-hour period from the raw departures: the analysis window opens at
                // 07:00, which would cut an AM block that starts at 06:00 down to under an hour.
                .map(({ startHour, endHour }) => [...new Set(raw.departureTimes)].sort((a, b) => a - b).filter(t => t >= startHour * 60 && t < endHour * 60))
                .filter(block => block.length >= MIN_SCHEDULE_DEPARTURES)
                .map(block => {
                    if (block.length < MIN_PEAK_BLOCK_DEPARTURES) return 'span';
                    const gaps = block.slice(1).map((t, i) => t - block[i]);
                    const span = block[block.length - 1] - block[0];
                    const tier = tierDeterminer(
                        gaps,
                        block.length,
                        span,
                        tiers,
                        criteria.graceMinutes,
                        criteria.maxGraceViolations,
                        criteria.gracePercent,
                        criteria.violationPercent,
                        { rawDepartureTimes: raw.departureTimes, analysisTimes: block, day: raw.day, routeType: raw.routeType },
                        criteria.violationPercentByTier,
                    );
                    return peakBlockHoldsTier(tier, gaps, span) ? tier : 'span';
                })
            : [];
        const splitPeakTier = peakBlockTiers.length > 0 && peakBlockTiers.every(t => t !== 'span')
            ? peakBlockTiers.reduce((worst, t) => ((TIER_RANK[t] ?? 99) > (TIER_RANK[worst] ?? 99) ? t : worst))
            : null;
        // #720: a route direction with one or two trips in the whole day is one-off service ("a few
        // trips a day"), however far apart they run: coast-rta TL-137 runs 13:15 and 20:15 and read
        // regular/infrequent. Counted over all of the direction's patterns that day, so a feed that
        // splits a timetable over many shapes (CapMetro, TriMet) keeps its classes.
        const fewTripsADay = (routeDirDayDepartures.get(`${raw.route}::${raw.dir}::${raw.day}`) ?? 0) <= 2;
        const isLimitedService = isSplitPeakService || spanMins <= BURST_MAX_SPAN_MINUTES || (!isOvernightFallback && coverage < ALL_DAY_MIN_COVERAGE);
        // CIV-4871: one argument list for both tier reads (it was written out twice).
        const tierArgs = [
            analysisGaps,
            analysisWindow.length,
            spanMins,
            tiers,
            criteria.graceMinutes,
            criteria.maxGraceViolations,
            criteria.gracePercent,
            criteria.violationPercent,
            {
                rawDepartureTimes: raw.departureTimes,
                analysisTimes: analysisWindow,
                day: raw.day,
                routeType: raw.routeType,
            },
            criteria.violationPercentByTier,
        ] as const;
        const tierDetail = tierDeterminer === determineTierWithEdgeGapAllowance
            ? determineTierWithEdgeGapAllowanceDetail(...tierArgs)
            : null;
        const determinedTier = tierDetail?.tier ?? tierDeterminer(...tierArgs);
        const edgeGapAllowance = tierDetail?.edgeGapAllowance;
        // `span` used to combine two different ideas: a genuinely irregular burst (school
        // service, one or two trips) and a route with a stable schedule that only operates during
        // one period (NRT's evening routes). Require enough repeated service to distinguish them.
        // The 07:00–22:00 coverage check remains a coverage signal, not proof of irregularity.
        // Three repeated departures are the minimum evidence for a schedule; one or two trips
        // remain irregular even when their single gap happens to match a published tier.
        const hasSustainedCadence = analysisWindow.length >= MIN_SCHEDULE_DEPARTURES && determinedTier !== 'span';
        // The overnight fallback exists for genuinely overnight-only service. One or two trips
        // that merely fall outside the daytime window (stl AOUT2626E: 06:09 and 10:07) are made
        // irregular below, as they would be inside it, when the route has regular service (#732).
        const tooFewFallbackTrips = isOvernightFallback && analysisWindow.length < MIN_SCHEDULE_DEPARTURES;
        const windowedClass = fewTripsADay
            ? 'irregular'
            : isSplitPeakService
            ? (splitPeakTier != null ? 'time-limited' : 'irregular')
            : isLimitedService
            ? (hasSustainedCadence ? 'time-limited' : 'irregular')
            : 'regular';
        // #1254: the raw rush-hour counts only lift a one-off pattern whose blocks hold a tier.
        const earlySplitPeakHolds = earlySplitPeak && windowedClass === 'irregular' && !fewTripsADay && splitPeakTier != null;
        const serviceClass = earlySplitPeakHolds ? 'time-limited' : windowedClass;
        const peakTier = isSplitPeakService || earlySplitPeakHolds ? splitPeakTier : null;
        // A regular route that is slower than the published finite tiers is infrequent. Only
        // genuinely irregular service keeps the span sentinel used by the UI and map filters.
        const tier = serviceClass === 'irregular'
            ? 'span'
            : peakTier ?? (determinedTier === 'span' ? 'infrequent' : determinedTier);
        // Rush-hour-only and limited: dedupe never lets it take an all-day pattern's slot (#720).
        const rushHourOnly = serviceClass === 'time-limited' && peakTier != null;
        // A burst (≤90 minutes, the limited-service rule above) and the route direction's regular
        // all-day patterns. Used below to demote short-turn and burst variants (#732). The burst
        // is measured over the whole day's window, not the rail midday sample: a 64-train AM
        // pattern of TTC Line 1 has a short midday tail but is not a burst.
        const routeDirDayKey = `${raw.route}::${raw.dir}::${raw.day}`;
        const isBurst = windowedTimes[windowedTimes.length - 1] - windowedTimes[0] <= BURST_MAX_SPAN_MINUTES;
        // The whole day's departures, so a burst before 07:00 or after midnight is compared with
        // the hours the regular pattern really runs.
        const rawSpan: [number, number] = [Math.min(...raw.departureTimes), Math.max(...raw.departureTimes)];
        if (serviceClass === 'regular' && windowedTimes.length >= MIN_SCHEDULE_DEPARTURES) {
            // A regular pattern without shape data is kept as '' so the coverage checks below fail.
            const routeShapes = routeDaysWithRegularService.get(`${raw.route}::${raw.day}`) ?? [];
            routeShapes.push(raw.shapeId ?? '');
            routeDaysWithRegularService.set(`${raw.route}::${raw.day}`, routeShapes);
            const lists = regularTimesByRouteDirDay.get(routeDirDayKey) ?? [];
            lists.push({ times: raw.departureTimes, shapeId: raw.shapeId ?? undefined });
            regularTimesByRouteDirDay.set(routeDirDayKey, lists);
        }

        const stats = computeHeadwayStats(analysisWindow);
        
        const resourceStats = computeResourceStats(
            stats.avg, 
            { start: windowedTimes[0], end: windowedTimes[windowedTimes.length - 1] }, 
            windowedTimes.length, 
            criteria
        );

        const result: AnalysisResult = {
            route: raw.route,
            day: dayType,
            dir: raw.dir,
            avgHeadway: Math.round(stats.avg),
            medianHeadway: Math.round(stats.median),
            plainMedianHeadway: Math.round(stats.plainMedian),
            tier,
            edgeGapAllowance,
            serviceClass,
            rushHourOnly: rushHourOnly || undefined,
            tripCount: windowedTimes.length,
            gaps: stats.gaps,
            times: windowedTimes,
            peakHeadway: stats.peakHeadway ? Math.round(stats.peakHeadway) : undefined,
            baseHeadway: stats.baseHeadway ? Math.round(stats.baseHeadway) : undefined,
            peakWindow: stats.peakWindow,
            reliabilityScore: stats.reliabilityScore,
            consistencyScore: stats.consistencyScore,
            bunchingPenalty: stats.bunchingPenalty,
            outlierPenalty: stats.outlierPenalty,
            headwayVariance: stats.variance,
            bunchingFactor: stats.bunchingFactor,
            serviceSpan: { start: windowedTimes[0], end: windowedTimes[windowedTimes.length - 1] },
            routeType: raw.routeType,
            modeName: raw.modeName,
            railLike: isRail,
            serviceIds: raw.serviceIds,
            leavesInPeriods: raw.leavesInPeriods,
            warnings: isOvernightFallback
                ? [...(raw.warnings ?? []), 'Overnight-only service (outside daytime analysis window)']
                : raw.warnings,
            daysIncluded: [raw.day],
            previousNightTail: tailDays.has(`${raw.route}::${raw.dir}::${raw.day}`) || undefined,
            headsign: raw.headsign,
            routeVariant: raw.routeVariant,
            shapeId: raw.shapeId,
            ...resourceStats
        };
        perDayResults.set(`${raw.route}::${raw.dir}::${raw.headsign ?? ''}::${raw.shapeId ?? ''}::${raw.routeVariant ?? ''}::${raw.day}`, { dayType, day: raw.day, result, rawTimes: raw.departureTimes });
        if (isBurst && serviceClass === 'time-limited') burstResults.push({ key: routeDirDayKey, span: rawSpan, result });
        if (tooFewFallbackTrips && serviceClass !== 'irregular') fallbackStrays.push({ key: `${raw.route}::${raw.day}`, result });
    }

    // Short-turn and burst variants (#732). Three to seven trips packed into ≤90 minutes pass the
    // three-departure check, so a short turn of a frequent route reads as its own time-limited
    // tier-10 service (mta-maryland 22 COLD SPRING METRO: 3 trips 14:30-14:37; mbta 455
    // Wonderland: 4 trips 04:45-05:35; ttc 340 shape 1122570: 3 trips 25:31-26:04). When the
    // same route direction runs a regular pattern that day, and that pattern runs while the
    // burst does (departures within the hour on both sides of the burst, or two during it), the burst is a
    // variant of it,
    // not a schedule of its own: irregular, like other one-off trips, so it sets no tier and the
    // worst-direction rule skips it (the same regular-sibling test as that rule's infrequent-
    // sibling drop). Otherwise the burst keeps its class:
    // - capmetro splits all-day routes like 310 into one time-limited shape per 60-120 minutes
    //   with no regular shape, and each slice stands for the route in its hours;
    // - capmetro 20 SB's evening shapes 753 (20:02-22:37) and 757 (22:07-23:07) run after its
    //   regular shapes end (721 runs 05:04-07:44 plus one 21:37 trip), so they are the route's
    //   evening service.
    for (const { key, span, result } of burstResults) {
        const from = span[0] - BURST_SIBLING_WINDOW_MINUTES;
        const to = span[1] + BURST_SIBLING_WINDOW_MINUTES;
        // The regular pattern must run on both sides of the burst (a departure within the hour
        // before it starts and within the hour after it ends) or at least twice during it. A
        // burst just before the regular pattern starts or just after it ends is the only
        // service in that hour and stays visible.
        const siblingTimes = (regularTimesByRouteDirDay.get(key) ?? []).flatMap(({ times }) => times);
        const before = siblingTimes.some(t => t >= from && t <= span[0]);
        const after = siblingTimes.some(t => t >= span[1] && t <= to);
        const during = siblingTimes.filter(t => t >= span[0] && t <= span[1]).length >= 2;
        if (!(before && after) && !during) continue;
        // Only when the direction's regular patterns draw the burst's road: a burst on its own
        // street (pace 533's 3 morning trips along Molitor Rd, a school run to one campus) stays
        // visible. Every regular shape of the direction must cover it on its own, because the map
        // draws one shape per headsign and which one wins is decided later (ttc 39S Tapscott is
        // covered by shape 1122696 but not by 1122695, the one drawn for Finch Station).
        const siblingShapes = (regularTimesByRouteDirDay.get(key) ?? []).map(({ shapeId }) => shapeId);
        if (siblingShapes.length === 0
            || !siblingShapes.every(shapeId => shapeId && isShapeCovered(result.shapeId, [shapeId]))) continue;
        result.serviceClass = 'irregular';
        result.tier = 'span';
        demotedBursts.add(result);
    }

    // One or two trips outside the daytime window are irregular when the route runs regular
    // service that day (stl 26: the synthesized direction's 06:09 and 10:07 beside a 68-trip
    // direction). Without it they keep their class: capmetro gives every 322 trip pair its own
    // shape, and the one pair that falls outside the window is the route's only drawn feature.
    for (const { key, result } of fallbackStrays) {
        const routeShapes = routeDaysWithRegularService.get(key);
        if (!routeShapes || routeShapes.length === 0
            || !routeShapes.every(shapeId => shapeId !== '' && isShapeCovered(result.shapeId, [shapeId]))) continue;
        result.serviceClass = 'irregular';
        result.tier = 'span';
        demotedBursts.add(result);
    }

    // Roll up per-day results into day-type summaries
    const rollupGroups = new Map<string, { dayType: DayType; entries: { day: DayName; result: AnalysisResult; rawTimes: number[] }[] }>();
    for (const [, entry] of perDayResults) {
        const key = `${entry.result.route}::${entry.result.dir}::${entry.result.headsign ?? ''}::${entry.result.shapeId ?? ''}::${entry.result.routeVariant ?? ''}::${entry.dayType}`;
        if (!rollupGroups.has(key)) rollupGroups.set(key, { dayType: entry.dayType, entries: [] });
        rollupGroups.get(key)!.entries.push({ day: entry.day, result: entry.result, rawTimes: entry.rawTimes });
    }

    const results: AnalysisResult[] = [];

    for (const [, group] of rollupGroups) {
        const { dayType, entries } = group;
        if (entries.length === 0) continue;

        // A day whose only service is the previous night's after-midnight tail (#718) does not
        // set the tier or service class while another day in the group has its own service.
        const ownServiceEntries = entries.filter(e => !e.result.previousNightTail);
        const ownOrAllEntries = ownServiceEntries.length > 0 ? ownServiceEntries : entries;
        // A day on which this pattern is only a demoted burst (#732) does not set the tier or
        // class while another day runs it as a schedule: translink 4 Downtown runs 13 trips
        // 19:38-23:49 Monday to Thursday, but only its first 3 on Friday.
        const scheduledEntries = ownOrAllEntries.filter(e => !demotedBursts.has(e.result));
        const tierEntries = scheduledEntries.length > 0 ? scheduledEntries : ownOrAllEntries;
        // CIV-1084: one weekday that reads one-off does not make the whole Weekday one-off while at
        // least three others run it as a schedule. Pierce County Ferries 18987 drops one midday
        // sailing on alternate Mondays, so that Monday reads split-peak and the Weekday flipped
        // between one-off and every 70 from week to week. That day still holds the tier at
        // infrequent at best (never better than it runs), and the weekday-variation note shows.
        // The other days must each hold a period headway: GO 90 to Oshawa runs 05:30, 00:55 and
        // 02:20 Monday to Thursday and drops the 00:55 on Friday, which leaves nothing to rate.
        const irregularWeekdays = dayType === 'Weekday' ? tierEntries.filter(e => e.result.serviceClass === 'irregular') : [];
        const loneIrregularWeekday = irregularWeekdays.length === 1 && tierEntries.length >= 4
            && tierEntries.every(e => e === irregularWeekdays[0] || Object.values(computePeriodHeadways(e.result.times)).some(v => v != null))
            ? irregularWeekdays[0] : null;
        const classEntries = loneIrregularWeekday ? tierEntries.filter(e => e !== loneIrregularWeekday) : tierEntries;
        const INFREQUENT_VAL = 1e6; // sentinel: worse than any real tier, better than span (Infinity)
        const tierValues = classEntries.map(e =>
            e.result.tier === 'span' ? Infinity
            : e.result.tier === 'infrequent' ? INFREQUENT_VAL
            : parseInt(e.result.tier)
        );
        const worstTierValue = Math.max(...tierValues, loneIrregularWeekday ? INFREQUENT_VAL : -Infinity);
        const worstTier = worstTierValue === Infinity ? 'span'
            : worstTierValue >= INFREQUENT_VAL ? 'infrequent'
            : String(worstTierValue);
        // Compared on the public scale: weekdays graded 8 and 10 both show as every 10, so they
        // don't "vary by day" (CIV-1846, #1584: Lawrence KU 43).
        const publicGrade = (tier: string) => {
            const n = Number(tier);
            return Number.isFinite(n) ? String(publicTierOf(n) ?? tier) : tier;
        };
        const weekdayTierVariation = dayType === 'Weekday'
            && new Set(tierEntries.map(entry => publicGrade(entry.result.tier))).size > 1;
        const ownServiceClass = classEntries.some(e => e.result.serviceClass === 'irregular')
            ? 'irregular'
            : classEntries.some(e => e.result.serviceClass === 'time-limited')
            ? 'time-limited'
            : 'regular';

        // Weekday: the representative weekday is chosen over all five weekdays, so a route
        // that runs on only some of them (clemson-cat TL-24, Thu+Fri nights) has no service on
        // it. Such a route is shown as infrequent ("limited") with no headway or timetable,
        // not as a frequency tier taken from the days it does run (#710).
        const weekdayIndex = dayType === 'Weekday'
            // A weekday whose only service is the previous night's tail counts as unserved (#718).
            ? representativeWeekdayIndex(WEEKDAYS.map(day => {
                const entry = entries.find(e => e.day === day);
                return entry && !entry.result.previousNightTail ? entry.result.times.length : 0;
            }))
            : undefined;
        // Whether a route runs on only some weekdays is decided per route direction, across all
        // of its shapes and patterns, never per pattern: LANTA and Lancaster give each weekday's
        // service its own shape, so every single pattern runs on one weekday although the route
        // runs on all five. A pattern of a full-week route keeps the typical served-day rollup.
        const partialWeekday = dayType === 'Weekday'
            && isPartWeekDirection(routeDirWeekdays(entries[0].result.route, entries[0].result.dir));
        // The weekdays themselves, for the card, agency page and MCP to name (#710): the route
        // direction's set above, published below five weekdays (a 3-4 day route keeps its tier
        // and still says which days). Only where the set agrees with the count the partial
        // decision read, so a supplied count that overrules the raw days publishes nothing.
        const directionWeekdays = rawWeekdays.get(`${entries[0].result.route}::${entries[0].result.dir}`);
        const runDays = dayType === 'Weekday' ? weekdayRunDays?.get(`${entries[0].result.route}::${entries[0].result.dir}`) : undefined;
        const publishedWeekdayDays = weekdayRunDays
            ? runDays?.weekdayDays
            : dayType === 'Weekday' && directionWeekdays != null
            && directionWeekdays.size >= 1 && directionWeekdays.size < WEEKDAYS.length
            && directionWeekdays.size === routeDirWeekdays(entries[0].result.route, entries[0].result.dir)
            ? WEEKDAYS.filter(day => directionWeekdays.has(day))
            : undefined;
        const repEntry = weekdayIndex != null && !partialWeekday
            ? entries.find(e => e.day === WEEKDAYS[weekdayIndex])!
            : representativeRollupEntry(entries);
        const rep = repEntry.result;
        // The representative day's only service is the previous night's tail (clemson-cat TL-24
        // Sunday: 00:00-02:30 only, continuing Saturday 17:00-23:59). Same presentation as a
        // partial weekday: limited, with no headway or timetable, instead of a frequency tier
        // taken from another night's trips (#718).
        const previousNightTailOnly = !partialWeekday && rep.previousNightTail === true;
        const noTimetable = partialWeekday || previousNightTailOnly;
        const serviceClass = previousNightTailOnly ? 'time-limited' : ownServiceClass;
        // #720: a rollup that reads one-off (irregular) stays one-off whatever weekdays it runs on.
        const oneOff = ownServiceClass === 'irregular';
        // CIV-2025: a train's Weekday figure reads the representative day's whole schedule, as a bus's does (no midday,
        // median-count weekday pick for rail). `railLike` stays on the result as a label for audits only.
        const isRailRollup = rep.railLike ?? isRailLikeRoute({ routeType: rep.routeType });
        const rollupStatsBase = rep.times;
        const stats = computeHeadwayStats(rollupStatsBase);
        const rollupTimes = noTimetable ? [] : rollupStatsBase;
        // CIV-4820: a partial-weekday row keeps no timetable, so no headway, but its trips are counted, so its trip count and
        // hours agree with its first and last trip. With two or more trips they are counted only where every weekday it runs
        // has trips in the same hours (Comox Valley 14): the count is one day's, and a route that runs Monday mornings and
        // Tuesday afternoons would name Monday's hours for both. The whole day's trips, not the grading window's: RTC Quebec 530's
        // 6:22 AM trip counts beside its 7:17 and 7:39.
        const ownTripTimes = partialWeekday && !previousNightTailOnly
            && (repEntry.rawTimes.length === 1 || sameTripHours(ownServiceEntries.map(e => e.rawTimes))) ? repEntry.rawTimes : undefined;
        const avgTrips = Math.round(totalDepartures(entries.map(e => e.result.tripCount)) / entries.length);
        const allStarts = entries.map(e => e.result.serviceSpan?.start ?? 0);
        const allEnds = entries.map(e => e.result.serviceSpan?.end ?? 0);
        const allServiceIds = [...new Set(entries.flatMap(e => e.result.serviceIds || []))];
        const allWarnings = [...new Set(entries.flatMap(e => e.result.warnings || []))];
        const daysIncluded = entries.map(e => e.day);

        if (dayType === 'Weekday' && daysIncluded.length < 5) {
            const missing = WEEKDAYS.filter(d => !daysIncluded.includes(d));
            allWarnings.push(`Only runs ${daysIncluded.length}/5 weekdays (missing: ${missing.join(', ')})`);
        }

        const span = { start: Math.min(...allStarts), end: Math.max(...allEnds) };
        const resourceStats = computeResourceStats(stats.avg, span, avgTrips, criteria);

        results.push({
            route: rep.route,
            day: dayType,
            dir: rep.dir,
            avgHeadway: stats.avg,
            medianHeadway: stats.median,
            plainMedianHeadway: stats.plainMedian,
            peakHeadway: stats.peakHeadway,
            baseHeadway: Math.round(stats.baseHeadway * 10) / 10,
            peakWindow: stats.peakWindow,
            serviceSpan: span,
            tier: oneOff ? 'span' : noTimetable ? 'infrequent' : worstTier,
            partialWeekday: partialWeekday || undefined,
            // Periods it runs in on the weekdays it does serve, so "any frequency" in that
            // period still draws it as limited while a frequency threshold hides it. A day that
            // only carries the previous night's tail marks no period (#718).
            partialWeekdayPeriods: partialWeekday
                // 00:00-form times get the same +24 h copy the period headways use, so a
                // 00:30 departure counts toward the late period.
                ? TIME_PERIODS.filter(p => ownServiceEntries.some(e =>
                    forCrossMidnightWindow(e.rawTimes, p.endHour * 60).some(t => t >= p.startHour * 60 && t < p.endHour * 60))).map(p => p.key)
                : undefined,
            leavesInPeriods: partialWeekday ? PERIOD_KEYS.filter(k => ownServiceEntries.some(e => e.result.leavesInPeriods?.includes(k))) : undefined,
            weekdayDays: publishedWeekdayDays,
            weekendDays: runDays?.weekendDays,
            previousNightTailOnly: previousNightTailOnly || undefined,
            // The rollup is rush-hour-only when every pattern-day it reads is (#720).
            rushHourOnly: classEntries.every(e => e.result.rushHourOnly) || undefined,
            weekdayTierVariation: (weekdayTierVariation && !noTimetable) || undefined,
            // The allowance is part of a frequency, so a row that keeps none has none (CyRide A, CIV-6773).
            edgeGapAllowance: noTimetable ? undefined : (() => {
                const sides = new Set(entries.map(e => e.result.edgeGapAllowance).filter(Boolean));
                return sides.size > 1 ? 'both' : [...sides][0];
            })(),
            // Partial-weekday routes are limited service: the "hide limited" toggle hides them
            // on every surface (map, lists, counts), like any other time-limited route (#710).
            // One-off service stays one-off on the weekdays it runs (#720): coast-rta's TL-1xx
            // trippers run once a day on one or two weekdays.
            serviceClass: partialWeekday && !oneOff ? 'time-limited' : serviceClass,
            tripCount: avgTrips,
            gaps: stats.gaps,
            times: rollupTimes,
            ownTripTimes,
            reliabilityScore: stats.reliabilityScore,
            consistencyScore: stats.consistencyScore || 0,
            bunchingPenalty: stats.bunchingPenalty || 0,
            outlierPenalty: stats.outlierPenalty || 0,
            headwayVariance: stats.variance,
            bunchingFactor: stats.bunchingFactor,
            routeType: rep.routeType,
            modeName: rep.modeName,
            railLike: isRailRollup,
            serviceIds: allServiceIds,
            warnings: allWarnings.length > 0 ? allWarnings : undefined,
            daysIncluded,
            headsign: rep.headsign,
            routeVariant: rep.routeVariant,
            shapeId: rep.shapeId,
            ...resourceStats
        });
    }

    return results;
}
