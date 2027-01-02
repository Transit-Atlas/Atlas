/**
 * CIV-4109: the card-headway RULES: when a card row shows a number, "limited" or no regular cadence. Moved verbatim from
 * effectiveHeadway.ts (which re-exports every name); the list and stretch helpers (stretchCard, effectiveHeadway's list
 * code) call these, and nothing here calls them back: this file reads only the leaves periodEdgeWords, routeContract and
 * regularService, so there is no import cycle.
 *
 * The predicates overlap on purpose (a row can be "irregular" for four reasons); routeCardDisplayHeadway is the one
 * ordered check, and its numbered comments say which rule wins and why.
 */
import { isOnDemandRoute, onlyLetsOffInPeriod } from './onDemandRoute';
import { ownDeparturesInPeriod } from './ownDepartures';
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { isHourInPeriod, MINUTES_PER_DAY, PERIOD_MINUTES, TIME_PERIODS, type PeriodKey } from './config';
import { hasNoPeriodService, PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import { hourlyHeadways } from './routeReadingFields';
import { buildRouteServiceSummary, metricValueForPeriod } from './routeFacts';
import { pairedTripPeriodFloor, pairedTripSafeHeadway } from './pairedTripFloor';
import { isLongWait, namedLongWaits } from './oneLongWait';
import { EVERY_HOUR_STEADY_RATIO, MIN_SCHEDULE_DEPARTURES, SLOW_START_STEADY_RATIO } from './rules/frequency';
import { rowReadsPeriodEdge, routeCardPeriodShapeText } from './periodEdgeWords';
import { isOneGapRow } from './routeContract';
import { hasRegularServiceInPeriod } from './regularService';
import { edgeHasTimes } from './periodEdge';
import { rowCardPeriodEdge } from './measuringStop';

/**
 * A handful of trips bunched into a small part of the period (school trips, a short-turn
 * burst): the full-window wait is at least 8x the median, and departures fall in fewer than
 * half of the period's hours. The median is then the gap inside the burst, not a cadence
 * (#826: LANTA 410 Dieruff High School, CityLink ORANGE Fayette Plaza). The hours check keeps
 * dense service that runs the whole period but has a long edge gap (Metromover evening, STM 51
 * AM). Service that starts late in the period and keeps running after it (Sunday AM on the
 * subway) is a real cadence, not a bunch. Rows with no hourly data cannot be judged and keep
 * their median.
 */
function isBunchedPeriod(p: ShapeProperties, period: Exclude<TimePeriod, 'all'>): boolean {
  const median = p.headwayByPeriod?.[period];
  const coverage = p.periodCoverageHeadway?.[period];
  const byHour = hourlyHeadways(p);
  if (median == null || coverage == null || coverage < 8 * median || !byHour) return false;
  const window = TIME_PERIODS.find(t => t.key === period);
  if (!window) return false;
  const activeHours = Object.entries(byHour)
    .filter(([hour, value]) => value != null && isHourInPeriod(Number(hour), period))
    .map(([hour]) => Number(hour));
  if (activeHours.length * 2 >= window.endHour - window.startHour) return false;
  const runsOn = activeHours.includes(window.endHour - 1) && byHour[window.endHour] != null;
  return !runsOn;
}

/**
 * The row departs in every hour of the period, with each hour's cadence and longest gap within
 * 1.5x the median. Its longest period gap then falls at a period edge or a hand-off between
 * patterns, not inside the service: TTC 927 Kipling via Humber
 * College resumes at 19:00 after the Attwell and Royalcrest patterns carry the PM peak, so its
 * downstream stops wait into the evening once while it then runs every 10 all evening, and
 * eastbound Steeles via Humber College runs every 10 with one 24 min gap.
 */
function runsEveryHourAt(p: ShapeProperties, period: Exclude<TimePeriod, 'all'>, median: number): boolean {
  const window = TIME_PERIODS.find(t => t.key === period);
  const byHour = hourlyHeadways(p);
  const gapByHour = p.maxGapByHour;
  if (!window || !byHour || !gapByHour) return false;
  for (let hour = window.startHour; hour < window.endHour; hour++) {
    const value = byHour[hour];
    const gap = gapByHour[hour];
    if (value == null || value > median * EVERY_HOUR_STEADY_RATIO || gap == null || gap > median * EVERY_HOUR_STEADY_RATIO) return false;
  }
  return true;
}

/** The row's own departures in the period (departuresByHour), or null on data without the counts. */
function periodDepartureCount(p: ShapeProperties, period: PeriodKey): number | null {
  if (!p.departuresByHour) return null;
  const { start, end } = PERIOD_MINUTES[period];
  let n = 0;
  for (const [hour, count] of Object.entries(p.departuresByHour)) {
    const h = Number(hour) * 60;
    // Overnight runs past midnight (26:00-30:00): the next morning's clock hours 2-5 count too, as the pipeline reads them.
    if ((h >= start && h < end) || (h + MINUTES_PER_DAY >= start && h + MINUTES_PER_DAY < end)) n += count ?? 0;
  }
  return n;
}

/**
 * #773: fewer of the row's own departures in the period than a schedule needs (#720: MIN_SCHEDULE_DEPARTURES). A row that
 * reads its stretch's words for the period (the main stretch's "every 30 min, with one 60 min gap", #934 / D6) speaks for
 * the stretch's trips, not only its own, as the CIV-1069 sweep counts it: MTA Q115 Sunday Late to Jamaica, 2 own trips.
 */
export function rowTooFewInPeriod(p: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all') return false;
  if (rowCarriesStretchWords(p, period)) return false;
  const n = periodDepartureCount(p, period as PeriodKey);
  return n != null && n > 0 && n < MIN_SCHEDULE_DEPARTURES;
}

/**
 * #773 (Ryan, 2026-11-22: "Look into it more"): the per-period stand-in for the old all-day "infrequent" grade, from tests
 * Atlas already uses. A row is irregular in a period when it has fewer of its own departures there than a schedule needs
 * (#720: MIN_SCHEDULE_DEPARTURES), when it has no regular service there (the card's "Irregular",
 * hasRegularServiceInPeriod), or when its value is one gap between a few departures (#955, isOneGapRow). On the internal 'all' path (no screen picks it) the all-day grade still decides.
 */
export function rowIrregularInPeriod(p: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all') return p.tier === 'infrequent';
  if (rowTooFewInPeriod(p, period) || isOneGapRow(p, period)) return true;
  return !hasRegularServiceInPeriod(p, period) && !rowSteadyToPeriodEdge(p, period as PeriodKey);
}

/**
 * #773: a row that starts late or stops early in the period (its own period edge, read from its own departures with the
 * stretches' steadiness test, CIV-1959, or its stretch's edge that the row carries: the card's "every 30 min until
 * 12:24 AM") has regular service for the part it runs;
 * the route's period value is empty only because the period is not covered end to end. Cobb Linc 30, AC Transit 14 and
 * STM 12 Late and TTC 960 Sunday AM keep their number.
 */
function rowSteadyToPeriodEdge(p: ShapeProperties, period: PeriodKey): boolean {
  // CIV-5417 (manager's 1, accuracy first): the steadiness rule reads the measuring stop's edge too, as the card's number and
  // words do (CIV-3676), so the map's filter agrees with the card. That moved 2 overlays in the dry run: LA Metro 251 weekday
  // PM peak at max 10, MTD 50 Saturday AM peak at max 30. The CIV-5405 stand-in stays out of it (words only).
  const own = rowCardPeriodEdge(p, period);
  if (edgeHasTimes(own)) return true;
  // A main or tail row that carries its stretch's edge words (#934, #1276: rowReadsPeriodEdge).
  const stretch = p.stretchPeriodEdge?.[period];
  return edgeHasTimes(stretch) && rowReadsPeriodEdge(p, period);
}

/**
 * #773 (gap words, Strategy's pick for Ryan, 2026-11-22): a row the all-day grade called infrequent has no cadence in the
 * period when its long gap, a long wait by the shared test (oneLongWait), is over PERIOD_COVERAGE_MAX_HEADWAY, or when its
 * own trips are unsteady and their full-window wait is over it (#962): the card and the lists read "Runs irregularly in this
 * period" (CTA 9 to Vincennes midday, two bursts 313 minutes apart). A shorter gap is named on the card (rowTrips). A row
 * that carries its stretch's words for the period speaks for the stretch and keeps its number.
 */
export function infrequentRowNoCadence(p: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all' || p.tier !== 'infrequent' || rowCarriesStretchWords(p, period)) return false;
  const median = p.headwayByPeriod?.[period];
  // #826: a row that runs in every hour of the period at its cadence has a hand-off at the period edge, not a hole (TTC 927).
  if (median != null && runsEveryHourAt(p, period, median)) return false;
  const longestGap = p.maxGapByPeriod?.[period];
  if (median != null && longestGap != null && isLongWait(longestGap, median) && longestGap > PERIOD_COVERAGE_MAX_HEADWAY) return true;
  const wait = p.periodCoverageHeadway?.[period];
  return p.headwayByPeriodSustained?.[period] === false && median != null && wait != null && wait > median && wait > PERIOD_COVERAGE_MAX_HEADWAY;
}

/** #773: the row reads its stretch's words for the period (#934 / D6: the main stretch's edge or one gap). */
export function rowCarriesStretchWords(p: ShapeProperties, period: TimePeriod): boolean {
  return (p.stretchRole === 'main' || rowReadsPeriodEdge(p, period)) && !isOneGapRow(p, period) && routeCardPeriodShapeText(p, period) != null;
}

/**
 * #773: an irregular row (rowIrregularInPeriod) has no number on the card when it has fewer own departures in the period
 * than a schedule needs (#720), or when its longest gap is over SLOW_START_STEADY_RATIO times its median, unless it runs
 * in every hour of the period at that median (runsEveryHourAt: a hand-off at the period edge, not a hole).
 * CIV-990, known weakness: the longest gap includes the period's edges, and the every-hour escape can never pass for a
 * row that starts or ends inside the period (a night route ending before the period does, #1121), so such a row loses
 * its number even when it is steady for the part it runs. The edge-free fix waits on Ryan; tests pin today's behaviour
 * (src/utils/__tests__/irregularRowPeriodEdge.test.ts).
 */
function irregularRowLosesNumber(p: ShapeProperties, period: Exclude<TimePeriod, 'all'>): boolean {
  if (!rowIrregularInPeriod(p, period)) return false;
  if (rowTooFewInPeriod(p, period)) return true;
  const median = p.headwayByPeriod?.[period] ?? p.headway ?? null;
  const longestGap = p.maxGapByPeriod?.[period];
  return median != null && longestGap != null && longestGap > median * SLOW_START_STEADY_RATIO && !runsEveryHourAt(p, period, median);
}

/**
 * Headway shown on route cards and lists (display only — filter decisions use shared/routeHeadwayFilter).
 *
 * The one ordered check: the first rule that applies decides, so an earlier rule always beats a later one.
 *   1. span tier: never a number (limited branches stay out of cadence rows).
 *   2. internal 'all' path on an infrequent tier: no number (#708).
 *   3. irregularRowLosesNumber: the row is irregular (too few trips, no regular service, one gap) AND its trips are too few
 *      or too uneven to name a number (#773, CIV-990). Beats 4 because it also covers rows whose tier is not infrequent.
 *   4. infrequentRowNoCadence: an infrequent-tier row whose long gap or unsteady wait is over the coverage max (#773, #962).
 *   5. unsustained period median: the period's own median, or none for a true bunch (#761, #826).
 *   6. the branch's display metric, then (in a period) no number where it has no service, else the shared headsign cadence.
 */
export function routeCardDisplayHeadway(p: ShapeProperties, period: TimePeriod): number | null {
  // 1. A numeric gap inside a short-turn/peak-only cluster is not sustained route
  // service. Keep limited branches out of normal route-card/list cadence rows.
  if (p.tier === 'span') return null;

  // 2. The internal 'all' path (no All day option, CIV-1097) has no single longest-gap measure to test the median against. An
  // infrequent-tier branch has no sustained all-day cadence, so a numeric all-day
  // value (Winter Park TL-42's 56 min across 3 trips a day) would mislead (#708).
  if (period === 'all' && p.tier === 'infrequent') return null;

  // 3. An irregular row with too few or too uneven trips (#773, CIV-990): no number.
  if (period !== 'all' && irregularRowLosesNumber(p, period)) return null;

  // 4. An infrequent-tier row with a hole in the period (#773, #962): no number.
  if (infrequentRowNoCadence(p, period)) return null;

  // 5. A period median marked as unsustained still describes the active period. Display that
  // period's cadence, never the all-day headline. Coverage data remains available to the
  // filter and the limited-service treatment elsewhere on the card.
  if (period !== 'all' && p.headwayByPeriodSustained?.[period] === false) {
    // Spread-out paired trips keep their coverage floor (#761); only a true bunch has no cadence.
    if (pairedTripPeriodFloor(p, period) == null && isBunchedPeriod(p, period)) return null;
    return pairedTripSafeHeadway(p, period, p.headwayByPeriod?.[period] ?? null);
  }
  // 6. The branch's own display metric, else the shared headsign cadence.
  const summary = buildRouteServiceSummary(p);
  // Cards show the destination/branch cadence. Use the shared headsign cadence only
  // when the branch has no more specific display metric.
  const branchHeadway = metricValueForPeriod(summary.display, period);
  if (branchHeadway != null) return branchHeadway;
  if (period !== 'all') {
    // An explicit null means this branch has no service in the selected period.
    // Do not replace that with a shared-stop cadence from another pattern or direction.
    if (hasNoPeriodService(p, period)) return null;
    return summary.shared.byHeadsignPeriod?.[period] ?? null;
  }
  return branchHeadway;
}

/**
 * Whether a route direction has scheduled departures during a specific time period.
 * Distinguishes between complete absence of service (0 trips) and partial/limited
 * service (e.g. route starting late or ending early in the period window).
 */
export function hasDirectionPeriodService(p: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all') return true;
  // CIV-8259: an on-demand row has no wait to show it runs then, so its trips do: its own, or those at any of its stops. Overnight keeps its own rule.
  if (isOnDemandRoute(p) && period !== 'overnight') return !onlyLetsOffInPeriod(p, period) && (ownDeparturesInPeriod((p.ownDeparturesByHour ?? p.departuresByHour ?? {}) as Record<string, number>, period) > 0 || Object.values(p.stopOwnDepartures ?? {}).some(stop => (stop[period] ?? 0) > 0));
  const worstCoverage = p.worstDirectionPeriodCoverageHeadway?.[period];
  const directionCoverage = p.periodCoverageHeadway?.[period];
  if (worstCoverage != null || directionCoverage != null) return true;
  if (p.headwayByPeriod && Object.prototype.hasOwnProperty.call(p.headwayByPeriod, period)) {
    return p.headwayByPeriod[period] != null;
  }
  const byHour = hourlyHeadways(p);
  if (byHour) {
    for (const [hourStr, val] of Object.entries(byHour)) {
      if (val != null && isHourInPeriod(Number(hourStr), period)) {
        return true;
      }
    }
  }
  if (p.worstDirectionPeriodCoverageHeadway && Object.prototype.hasOwnProperty.call(p.worstDirectionPeriodCoverageHeadway, period)) return false;
  if (p.periodCoverageHeadway && Object.prototype.hasOwnProperty.call(p.periodCoverageHeadway, period)) return false;
  if (p.headsignMinStopHeadwayByPeriod?.[period] != null) return true;
  return false;
}

/**
 * CIV-4831 (Ryan, 2026-12-10, picked 1): the long waits a row's gap words name, given the period's longest gap `gap`: up to
 * two from the period's three longest gaps (periodTopGaps, read only where their longest is `gap`, so they describe the same
 * departures), or null where three or more are long and the row names none. Without such data (older releases, or gaps
 * from another list) the words name `gap` alone, as before.
 */
export function rowGapWaits(p: ShapeProperties, period: TimePeriod, every: number, gap: number): number[] | null {
  const top = period === 'all' ? undefined : p.periodTopGaps?.[period];
  if (!top || Math.round(top[0]) !== Math.round(gap)) return [gap];
  return namedLongWaits(top, every);
}
