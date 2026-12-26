import type { ShapeProperties, TimePeriod } from './cardTypes';
import { fewOwnTripsWords } from './keptRowWords';
import { stretchStopOnlyDropsOff } from './stretchTripCount';
import { periodKeyForHour, toGtfsHour, type PeriodKey } from './config';
import { branchDisplayPeriodHeadway, buildRouteServiceSummary } from './routeFacts';
import { hasDirectionPeriodService, mainStretchEdge } from './effectiveHeadway';
import { MIN_SHARED_STOPS_FOR_TRUNK, dirIdNum, sharedStopIds, sharesOrderedTrunk } from './routeBranchGeometry';
import { failingRouteSharedRanges, sharedStretchStopPass } from './frequencySegments';
import { ownTripsKnown, rowRunsAllItsStretch, rowRunsUnderHalfItsStretch, rowTrips } from './rowTrips';
import { decodeStopRuns } from './stopRuns';
import { namesTwoLongWaits } from './oneLongWait';
import { routeFilterContract, SHARED_STRETCH_RATIO, stretchRowsFromMeta, trunkBeatsBranches } from './stretchCard';
import { hourHasService } from './periodActiveRanges';
import { rowIrregularInPeriod } from './effectiveHeadway';
import { medianHeadway } from './segmentStats';
import { totalDepartures } from './combinedService';
import type { SharedStretchReading } from './hourChartModel';
import { headwayInHour, hourlyHeadways, mainStretch } from './routeReadingFields';
import { MIN_CARD_ROW_DEPARTURES, THIN_HOUR_MAX_DEPARTURES } from './rules/frequency';
import { mainStretchData, mainStretchTripsInHour } from './measuringStop';
import { directionHourly, directionStretch } from './measuringStop';
import { ownBusesReading, routeCardRowValue } from './routeCardRowValue';
import { headwayPeriodShape } from './headwayText';
import { departuresInPeriodClockHours } from './routeRuns';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import type { PeriodEdge } from './periodEdge';
import { minutesPerTrip } from './hourWait';

// dirIdNum lives in routeBranchGeometry; re-exported so the card model's importers keep their path.
export { dirIdNum };

function hourlyNonNullCount(d: ShapeProperties): number {
  const hh = buildRouteServiceSummary(d).branch.byHour;
  if (!hh) return 0;
  return Object.values(hh).filter((v): v is number => v != null).length;
}

/**
 * Directions to feed the route-card sparkline.
 * Prefer dir 0 when it has hourly data; otherwise any direction with hourly
 * data (Anchorage 31/40/41/51 only encode dir 1). Never hard-require dir 0.
 */
export function sparklineSourceDirections(
  directions: ShapeProperties[],
  primaryMultiBranch?: ShapeProperties[] | null,
): ShapeProperties[] {
  if (primaryMultiBranch && primaryMultiBranch.some(d => hourlyNonNullCount(d) > 0)) {
    return primaryMultiBranch;
  }
  const withHours = directions.filter(d => hourlyNonNullCount(d) > 0);
  if (withHours.length === 0) return directions;
  const dir0 = withHours.filter(d => dirIdNum(d.directionId) === 0);
  if (dir0.length > 0) return dir0;
  // Pick the direction with the richest hourly series
  const bestDir = withHours.reduce((best, d) => (hourlyNonNullCount(d) > hourlyNonNullCount(best) ? d : best));
  const id = dirIdNum(bestDir.directionId);
  return withHours.filter(d => dirIdNum(d.directionId) === id);
}

/**
 * "All directions" hourly series: the worst direction each hour (longest
 * headway, fewest trips). Matches the filter rule that every direction must
 * pass. Hours where only one direction runs use that direction.
 */
export function worstDirectionByHour(
  series: Array<Partial<Record<number, number | null>>>,
  hours: readonly number[],
): Record<number, number | null> {
  const out: Record<number, number | null> = {};
  for (const h of hours) {
    const values = series
      .map(s => s[h])
      .filter((v): v is number => v != null && v > 0);
    out[h] = values.length > 0 ? Math.max(...values) : null;
  }
  return out;
}

/** Combined trunk headway from scheduled branch cadences on a shared section. */
function isLimitedBranch(d: ShapeProperties, period?: TimePeriod): boolean {
  // #773: in a period, a branch joins the shared number when it runs regularly there (rowIrregularInPeriod), not by the
  // old all-day grade.
  return (period != null ? rowIrregularInPeriod(d, period) : d.tier === 'infrequent')
    || d.tier === 'span'
    || /drop[- ]?offs?\s+only/i.test(d.headsign ?? '');
}

/**
 * CIV-4164: the shared part's wait for a period, read from the pipeline's main stretch (the Shared stretch row's own source),
 * never the branches' waits added up. Null where no counted branch carries a main stretch with a regular value in the period.
 */
export function groupTrunkHeadway(branches: ShapeProperties[], period: string): number | null {
  const counted = branches.filter(d => !isLimitedBranch(d, period as TimePeriod));
  for (const d of counted) {
    const main = stretchRowsFromMeta(d, period as TimePeriod).find(r => r.role === 'main');
    if (main) return main.value != null && main.value > 0 ? main.value : null;
  }
  return null;
}

/** Shared on-shape stops in the order used by the first branch, restricted to real, non-limited
 *  branches. Thin wrapper over routeBranchGeometry.ts's generic sharedStopIds. */
export function sharedStopIdsForBranches(branches: ShapeProperties[]): string[] {
  return sharedStopIds(branches.filter(d => !isLimitedBranch(d)));
}

/**
 * Atlas-Internal#2053: the stops of a direction's main stretch, as the release marks them on each of its lines, and the
 * destinations that run it: what a Shared stretch row's figure is read from, so what its hover lights,
 * with any stop every branch serves (branches that part and meet again, TTC 108). Null without marks.
 */
export function mainStretchHover(directionFeatures: readonly ShapeProperties[], branches: ShapeProperties[]): { sharedStopIds: string[]; headsigns: string[] } | null {
  const stops = new Set<string>(), headsigns = new Set<string>();
  for (const d of directionFeatures) {
    const onMain = decodeStopRuns(d.trunkStopMask);
    const own = (d.stopOrder ?? []).filter((_, i) => onMain[i] === 1);
    if (own.length < 2 || !d.headsign) continue;
    for (const id of own) stops.add(id);
    headsigns.add(d.headsign);
  }
  if (stops.size < 2) return null;
  for (const id of stopIdsEveryBranchServes(branches)) stops.add(id);
  return { sharedStopIds: [...stops], headsigns: [...headsigns] };
}

/**
 * #1622: the stops every real, non-limited branch serves, in the first branch's order: the stretch all of them run together.
 * sharedStopIdsForBranches keeps any stop two branches share, so with three branches it ran on along the two that stay
 * together (TransLink Expo Line eastbound: Waterfront to Braid, though King George leaves the line at Columbia).
 */
export function stopIdsEveryBranchServes(branches: ShapeProperties[]): string[] {
  const withStops = branches.filter(d => !isLimitedBranch(d) && (d.stopOrder?.length ?? 0) >= 2);
  if (withStops.length < 2) return [];
  const sets = withStops.map(d => new Set(d.stopOrder));
  return [...new Set(withStops[0].stopOrder)].filter(id => sets.every(set => set.has(id)));
}

/**
 * CIV-6680: the longest run of stops every real, non-limited branch serves one after another, in the same order, with no
 * stop of its own between: the stretch they truly run together. stopIdsEveryBranchServes keeps every shared stop, so
 * branches that split and rejoin ([1,2,3,4,5] and [1,2,9,4,5]) read as one stretch 1–5; this reads 1–2 (or 4–5).
 */
export function sharedRunEveryBranchServes(branches: ShapeProperties[]): string[] {
  const withStops = branches.filter(d => !isLimitedBranch(d) && (d.stopOrder?.length ?? 0) >= 2);
  if (withStops.length < 2) return [];
  const positions = withStops.map(d => { const at = new Map<string, number>(); d.stopOrder!.forEach((id, i) => { if (!at.has(id)) at.set(id, i); }); return at; });
  const shared = (id: string) => positions.every(at => at.has(id));
  const follows = (prev: string, id: string) => positions.every(at => at.get(id)! === at.get(prev)! + 1);
  let best: string[] = [], run: string[] = [];
  for (const id of withStops[0].stopOrder!) {
    if (!shared(id)) { run = []; continue; }
    run = run.length && follows(run[run.length - 1], id) ? [...run, id] : [id];
    if (run.length > best.length) best = run;
  }
  return best;
}

// CIV-4879: medianHeadway lives in segmentStats beside the one median, so effectiveHeadway can read it without an import cycle.
export { medianHeadway } from './segmentStats';

export function medianTerminalHeadway(branches: ShapeProperties[], period: TimePeriod): number | null {
  const vals = branches
    .map(d => {
      if (period !== 'all') {
        return branchDisplayPeriodHeadway(d, period as TimePeriod);
      }
      return buildRouteServiceSummary(d).branch.value;
    })
    .filter((v): v is number => v != null);
  return vals.length ? medianHeadway(vals) : null;
}

/** True when combined trunk is materially better than typical destination wait. */
export function shouldShowTrunkSummary(branches: ShapeProperties[], period: TimePeriod): boolean {
  const sustainedBranches = branches.filter(d => !isLimitedBranch(d, period));
  if (sustainedBranches.length < 2) return false;
  // Two headsigns sharing a direction_id aren't necessarily branches of one corridor -- an
  // agency can mislabel opposite directions with the same direction_id (#441). Only judge this
  // when real on-shape stop data exists for at least two branches; otherwise fall through to the
  // ratio check below unchanged (missing data must not silently hide a legitimate Combined row).
  const withRealStops = sustainedBranches.filter(d => (d.stopOrder?.length ?? 0) >= 2);
  if (withRealStops.length >= 2) {
    const shared = sharedStopIdsForBranches(withRealStops);
    const hasExplicitBranches = withRealStops.some(d => d.routeVariant?.trim());
    if (shared.length < (hasExplicitBranches ? 2 : MIN_SHARED_STOPS_FOR_TRUNK)) return false;
    if (!sharesOrderedTrunk(withRealStops[0], withRealStops[1], shared)) return false;
  }
  const periodKey = period !== 'all' ? period : 'midday';
  const trunk = groupTrunkHeadway(sustainedBranches, periodKey);
  const terminal = medianTerminalHeadway(sustainedBranches, period);
  if (trunk == null || terminal == null) return false;
  return trunkBeatsBranches(trunk, terminal);
}

/**
 * #1185: a direction whose main stretch is run by two or more patterns with no tail (TTC 29 southbound: 29A to Dufferin
 * Gate and 29C to Princes' Gates, both every 16 over the same stops, together every 8). The pooled main-stretch value
 * (stretchMeta.main) is what riders on the shared stops get.
 * - Different destinations: one row per destination, each keeping its own wait, under a "Shared stretch" row (TTC 504's
 *   pattern, stretchSharedHeadway).
 * - One destination (TTC 29 northbound, both to Wilson): the one row reads the pooled value.
 * Only when the pooled value is materially better than the patterns' own (the Combined rule); null otherwise.
 */
export function pooledMainStretch(
  directionFeatures: readonly ShapeProperties[],
  period: TimePeriod,
): { destinations: ShapeProperties[]; pooled: number } | null {
  if (period === 'all') return null;
  if (directionFeatures.some(d => d.stretchRole === 'tail')) return null;
  // The patterns that run in the period: one with no trips then has no row (GO KI's Georgetown at midday).
  const running = directionFeatures.filter(d => d.stretchRole === 'main' && (d.stretchIndex ?? 0) === 0 && hasDirectionPeriodService(d, period));
  // #1909: where the regular patterns are all one destination, a span pattern (a few trips, never a row of its own) is not
  // one of them; its trips are already in the pooled value. With two or more destinations it still counts, so a branch that
  // runs on past the others keeps its own wait (RTD 15 eastbound to Tower Rd, every 30 past Billings).
  const regular = running.filter(d => d.tier !== 'span');
  const mains = regular.length >= 2 && regular.every(d => sameDestination(d, regular[0])) ? regular : running;
  if (mains.length < 2) return null;
  const shared = stretchRowsFromMeta(mains[0], period).find(r => r.role === 'main');
  if (shared?.value == null || shared.noRegular) return null;
  // A pattern that runs but has no wait of its own to show keeps today's card (GO LW to Confederation).
  const own = mains.map(d => rowTrips(d, period, { ownTrips: true }).value);
  if (own.some(v => v == null)) return null;
  if (shared.value > medianHeadway(own as number[]) * SHARED_STRETCH_RATIO) return null;
  // One row per destination: the pattern that draws the most stops stands for it.
  const destinations: ShapeProperties[] = [];
  for (const d of mains) {
    const i = destinations.findIndex(c => sameDestination(c, d));
    if (i < 0) destinations.push(d);
    else if ((d.stopOrder?.length ?? 0) > (destinations[i].stopOrder?.length ?? 0)) destinations[i] = d;
  }
  return { destinations, pooled: shared.value };
}

/**
 * Two patterns are one destination when they share a headsign, or run the same stops whatever their headsigns say (#1909:
 * Intercity Transit 9X westbound alternates "Capital Mall-The Evergreen State College" and "Capital Mall - County
 * Courthouse" on one 22-stop path, every 15 together, every 30 each).
 */
function sameDestination(a: ShapeProperties, b: ShapeProperties): boolean {
  const headsign = (d: ShapeProperties) => (d.headsign ?? '').trim().toLowerCase();
  if (headsign(a) === headsign(b)) return true;
  return !!a.stopOrder?.length && a.stopOrder.join('|') === b.stopOrder?.join('|');
}

// Every feature of the direction carries the same stretchMeta; a direction of tails alone (MARTA 20) has no main feature.
function stretchMetaFeature(features: readonly ShapeProperties[]): ShapeProperties | undefined {
  return features.find(d => d.stretchRole === 'main') ?? features.find(d => mainStretch(d));
}

/**
 * CIV-3865: the one-gap words ("every 15 min, with one 32 min gap") the Shared stretch line carries when it reads a stretch
 * that runs unevenly in the period (stretchSharedHeadway's usual wait), so the line never hides the gap. Undefined elsewhere.
 */
export function stretchSharedGap(
  group: { directionFeatures?: ShapeProperties[] },
  period: TimePeriod,
  headway: number | null,
  /** False in the lists: they leave out the wait across the period's end (CIV-6261, added last) and the longer of two long waits (CIV-6793). */
  waitAcross = true,
): { every: number; gap: number; gaps?: readonly number[]; acrossEnd?: true } | undefined {
  if (period === 'all' || headway == null || !group.directionFeatures) return undefined;
  const meta = stretchMetaFeature(group.directionFeatures);
  const gap = meta?.stretchPeriodGap?.[period];
  if (gap) return gap.every === headway && gap.gap > gap.every ? gap : undefined;
  // CIV-5037: two long waits are both named ("every 15 min, with gaps of 32 and 40 min"), on the line's own number.
  // CIV-6793: on the card, also where the line reads the longer of the two; its value stays. The lists keep their own words.
  const two = meta?.stretchPeriodTwoGaps?.[period];
  if (two) return (waitAcross ? namesTwoLongWaits(two, headway) : two.every === headway) ? { every: two.every, gap: two.gaps[1], gaps: two.gaps } : undefined;
  // CIV-6261: else the one long wait that starts in the period and ends after it.
  const across = waitAcross ? meta?.stretchPeriodWaitAcross?.[period] : undefined;
  return across && across.every === headway ? { ...across, acrossEnd: true } : undefined;
}

/**
 * CIV-937: the "Shared stretch every N" row of a direction whose rows come from the stretches: the main stretch's own
 * value (stretchMeta.main) above its branch rows, each branch keeping its own wait. Only when the direction shows two
 * or more rows with a tail among them (the main stretch's own row is the branch that runs on past it), and the shared
 * value is materially better than the rows' (the Combined rule).
 * Null on data without the value, for All day, and for a period the main stretch has no regular cadence in.
 */
export function stretchSharedHeadway(
  group: { realTier: ShapeProperties[]; directionFeatures?: ShapeProperties[] },
  period: TimePeriod,
): number | null {
  if (period === 'all' || !group.directionFeatures) return null;
  const rows = group.realTier;
  // #1185: two or more destinations on one main stretch (pooledMainStretch) get the row too.
  if (rows.length < 2 || !(rows.some(d => d.stretchRole === 'tail') || rows.filter(d => d.stretchRole === 'main').length >= 2)) return null;
  // Every feature of the direction carries the same stretchMeta; a direction of tails alone (MARTA 20) has no main feature.
  const meta = stretchMetaFeature(group.directionFeatures);
  const shared = meta ? stretchRowsFromMeta(meta, period).find(r => r.role === 'main') : undefined;
  if (shared?.value == null || shared.noRegular) return null;
  const key = period as Exclude<TimePeriod, 'all'>;
  // CIV-3865 (Ryan, 2026-12-02, "1": the card adds a Shared stretch line): a period the stretch runs unevenly in reads its
  // longest gap, which kept the line off where buses come every 15 with one 32 min gap (OC Transpo 40 weekday PM peak). The
  // stretch's usual wait, the one its words name ("every 15 min, with one 32 min gap"), stands for it here.
  const sharedValue = meta?.stretchPeriodGap?.[key]?.every ?? shared.value;
  // CIV-2232 (Ryan, 2026-11-24, "1": keep the shared-stretch row when a branch turns Irregular): a row that reads Runs
  // irregularly only under CIV-2232 (uneven or too few trips past an hour) is no reason to drop the row.
  const trips = rows.map(d => rowTrips(d, period, { ownTrips: true }));
  // Its full-period wait stands in for its number in the comparison (King County 7 Saturday AM: Prentice St, gaps up to 62).
  // CIV-3865: a row with no number of its own (a pattern with a few trips in the period) is left out of the comparison
  // rather than keeping the line off (TTC 927 weekday AM peak: two rows every 10 on a stretch every 5).
  const rowValues = trips.map((t, i) => (t.irregularPastHour ? rows[i].periodCoverageHeadway?.[key] ?? t.longestGap : t.value)).filter((v): v is number => v != null);
  if (rowValues.length === 0) return null;
  // CIV-1143: no 4x limit here. This row names the shared stretch itself and the rows keep their own waits, so a slow
  // branch never makes it read faster than it is (TTC 52, SEPTA 63).
  return sharedValue <= medianHeadway(rowValues) * SHARED_STRETCH_RATIO ? sharedValue : null;
}

/**
 * CIV-6820 (Ryan's CIV-4206: the Shared stretch line stays above a direction's only row; his CIV-4425: that row shows only its own
 * buses): the card's line where its rows leave the main stretch's buses out of the period. Above a direction's only row that has
 * only some of them (Metra UP-N outbound weekday AM: one of the seven trains goes to Kenosha), and above several rows none of
 * which shows a number (CIV-6819). Where the only row shows a number of its own, only if the stretch is clearly more frequent
 * (SHARED_STRETCH_RATIO). Null where the stretch has no figure, and where its figure is past an hour from fewer than
 * MIN_CARD_ROW_DEPARTURES buses. The card only: the route lists keep their own words.
 */
export function cardStretchLine(
  group: { realTier: ShapeProperties[]; directionFeatures?: ShapeProperties[] },
  period: TimePeriod,
): { headway: number; edge?: PeriodEdge } | null {
  const rows = group.realTier;
  if (period === 'all' || period === 'overnight' || rows.length === 0) return null;
  // CIV-6775: nobody can board at the stop it would be read at (NJ Transit 551 to Philadelphia GP Outlets, weekday late: "every 59 min").
  if (stretchStopOnlyDropsOff(group.directionFeatures ?? rows)) return null;
  const main = directionStretch(rows[0]);
  const buses = main?.departuresByHour ? departuresInPeriodClockHours([{ departuresByHour: main.departuresByHour }], period) ?? 0 : 0;
  let saysAll = false;
  if (rows.length === 1) {
    // No own count at that stop: how many the row leaves out can't be told. Where the row's buses pass other stops in the period but none
    // passes that one, it leaves all of them out (SEPTA 17 to 2nd-Market, weekday 11 PM to 2 AM: 1 trip, while four go to Front-Market).
    const counts = rows[0].stopOwnDepartures;
    const atStop = main?.refStop != null ? counts?.[main.refStop] : undefined;
    const counted = atStop?.[period] || (atStop && Object.values(counts ?? {}).some(stop => (stop?.[period] ?? 0) > 0) ? 0 : undefined);
    // CIV-6775: with no count for the period, the 1 to 3 trips the row says are its own (RIPTA 6 weekday midday: "1 trip" of 12 buses, every 30).
    const said = rows[0].withoutTripWords ? undefined : fewOwnTripsWords(rows[0], period)?.trips;
    // Of 1 to 3 buses over an hour apart, a row that runs all the stretch's, or says as many, leaves the line nothing to add (Saint John 23,
    // weekday evening: 3 of 3). A wait of an hour or less keeps its line (London 19, Saturday evening: every 30 until 8:04 PM).
    saysAll = !rows[0].withoutTripWords && buses < MIN_CARD_ROW_DEPARTURES && ((said ?? 0) >= buses || rowRunsAllItsStretch(rows[0]));
    const own = counted ?? said;
    // Where its count can't be told but the day's shows most of the stretch's buses are other rows', and 4 or more run there, it leaves buses out.
    const leavesOut = own == null && !rows[0].withoutTripWords && buses >= MIN_CARD_ROW_DEPARTURES && !ownTripsKnown(rows[0], period) && rowRunsUnderHalfItsStretch(rows[0]);
    if (!leavesOut && (own == null || own >= buses)) return null;
  }
  const features = group.directionFeatures ?? rows;
  const meta = stretchMetaFeature(features) ?? rows[0];
  const figure = stretchRowsFromMeta(meta, period).find(r => r.role === 'main');
  const edge = mainStretchEdge(meta, period);
  const headway = edge?.every ?? (figure?.noRegular ? null : meta.stretchPeriodGap?.[period]?.every ?? figure?.value);
  if (headway == null || (saysAll && headway > PERIOD_COVERAGE_MAX_HEADWAY) || (!edge && headway > PERIOD_COVERAGE_MAX_HEADWAY && buses < MIN_CARD_ROW_DEPARTURES)) return null;
  const shown = rows.map(row => cardRowWait(row, features, period, headway)).filter(wait => wait != null);
  // A branch's own row with a number reads the range from the stretch to the branch (oneRowMainStretchHeadway, CIV-1447).
  const clearlyMore = rows.length === 1 && rows[0].stretchRole !== 'tail' && shown.every(wait => headway <= wait * SHARED_STRETCH_RATIO);
  return shown.length === 0 || clearlyMore ? { headway, ...(edge ? { edge } : {}) } : null;
}

/** The wait a row shows on the card beside the stretch's `headway`: null where it shows none (its trips and hours, or "Irregular"). */
function cardRowWait(row: ShapeProperties, features: readonly ShapeProperties[], period: PeriodKey, headway: number): number | null {
  const contract = routeFilterContract([...features], period);
  const value = routeCardRowValue(row, { period, hoveredHour: null, stretchMode: true, contract, noRegularService: contract != null && contract.filterValue == null && contract.runs, maxHeadway: Infinity });
  if (value.isLimited || value.rowNoRegular) return null;
  // CIV-3911: a row with the line's own gap words is read again from its own buses once the line is there.
  const gap = value.edgeText ? stretchSharedGap({ directionFeatures: [...features] }, period, headway) : undefined;
  const own = gap && value.edgeText === headwayPeriodShape(gap) ? ownBusesReading(row, period, headway) : undefined;
  return own ? ('own' in own ? own.own : null) : value.shownHeadway ?? value.headway ?? null;
}

/**
 * CIV-1447 (Ryan, 2026-11-13): a direction whose card has one row, and that row is a branch (a tail: its pattern runs the
 * main stretch and on past it), reads the range from the main stretch to the row ("every 15–54 min": NJ Transit 27 Sunday
 * midday toward Irvington, main stretch every 15, the branch every 54). This returns the main stretch's value for that row;
 * the row shows the range only where it is slower (headwayRangeShown). A direction with two or more rows keeps the
 * "Shared stretch every N" row instead (stretchSharedHeadway), and a one-row direction with no branch keeps one number.
 * Null for All day and Overnight, for a period the main stretch has no regular cadence in, and on data without the value.
 */
export function oneRowMainStretchHeadway(
  group: { realTier: ShapeProperties[]; span: ShapeProperties[] },
  period: TimePeriod,
): number | null {
  if (period === 'all' || period === 'overnight') return null;
  if (group.realTier.length !== 1 || group.span.length > 0) return null;
  const row = group.realTier[0];
  if (row.stretchRole !== 'tail') return null;
  const main = stretchRowsFromMeta(row, period).find(r => r.role === 'main');
  return main?.value != null && !main.noRegular ? main.value : null;
}

/**
 * Trunk hourly curve from combined stop headways (flat within each period). An hour no branch runs in stays empty
 * (CIV-1106): the period's value covers only the hours with service, so TTC 504 westbound shows no bar at 3 AM, when
 * no streetcar runs, beside the Overnight value at 2 AM. Data without hourly fields keeps the flat curve.
 */
export function trunkSparklineByHour(
  branches: ShapeProperties[],
  hours: readonly number[],
  /** CIV-3515: the card's own Shared stretch value for a period; where it has none, the branches' waits added up (groupTrunkHeadway). */
  sharedIn?: (period: PeriodKey) => SharedStretchReading | null,
): Record<number, number | null> {
  const hourly = branches.some(b => hourlyHeadways(b) || b.departuresByHour || b.maxGapByHour);
  const out: Record<number, number | null> = {};
  for (const h of hours) {
    const pk = periodKeyForHour(h);
    const inService = pk && (!hourly || branches.some(b => hourHasService(b, h)));
    const shared = inService ? sharedIn?.(pk) : null;
    // CIV-3909 (#2137): where the card has no Shared stretch line, the hour reads the main stretch's own departures in it, the
    // trips that really pass the shared part, before falling back to adding the branches' waits: SFMTA 38 toward Transit Center
    // overnight runs 2 an hour there, where 30 and 30 added made 15. An hour the branches give no number keeps no bar.
    const added = !inService || shared ? null : groupTrunkHeadway(branches, pk!);
    const stretchTrips = added == null ? 0 : mainStretchTripsInHour(branches, h);
    // CIV-5314: an hour the shared part has a figure of its own for needs no thin-hour check: it is counted from every trip there.
    const own = inService && shared ? mainStretchHour(branches, h) : undefined;
    if (own !== undefined) { out[h] = own; continue; }
    const trunk = !inService ? null : !shared ? (stretchTrips > 0 ? Math.round(minutesPerTrip(stretchTrips)) : added) : sharedReadingInHour(shared, h);
    out[h] = trunk == null ? null : thinHourHeadway(branches, h, trunk) ?? trunk;
  }
  return out;
}

/**
 * CIV-5314: the shared part's own figure for one hour, by Ryan's hour rule (CIV-4252, CIV-4878, CIV-5406: "An hour's figure is the
 * middle gap between that hour's departures, or its average gap if that is longer", for every hour figure), from every trip at
 * the stretch's stop. Null with one trip or none there: one bus gives no frequency (CIV-4882). Undefined on data without the
 * figure, where the hour still reads the card's line for its period (sharedReadingInHour). DRT 900 Saturday eastbound read every
 * 33 from 7 to 10 PM, the evening's one slow last hour, where a bus comes every 15.
 */
export function mainStretchHour(rows: readonly ShapeProperties[], h: number): number | null | undefined {
  const row = rows.find(r => directionHourly(r));
  if (!row) return undefined;
  // The stored figure widens past an hour with few trips, so one bus at 7:50 would read the 8 AM buses' every 10.
  if (directionStretch(row)?.departuresByHour && mainStretchTripsInHour([row], h) < 2) return null;
  return directionHourly(row)?.[h] ?? undefined;
}

/**
 * CIV-3515: the wait the card's own Shared stretch line gives one hour of its period. Its edge ("every 30 min until 12:11 AM")
 * sets which hours it speaks for: an hour that starts after the line ends has the line's "then" wait or no bar, one that ends
 * before it starts has its "before" wait or none.
 */
export function sharedReadingInHour(shared: SharedStretchReading, h: number): number | null {
  const hourStart = toGtfsHour(h) * 60;
  const edge = shared.edge;
  return edge?.until != null && hourStart >= edge.until ? edge.then ?? null
    : edge?.from != null && hourStart + 60 <= edge.from ? edge.before ?? null
      : edge?.every ?? shared.headway;
}

/**
 * The hour's own wait from the branches' departures, when the hour is thin and the period's value would overstate it
 * (CIV-1106): TTC 504 eastbound at 3 AM has one or two streetcars, not "every 10". Thin means every branch has no
 * hourly headway or at most three departures in the hour; the hour's own wait counts only when it is at least twice
 * the period's, so a busy hour, or one a few minutes off its period, keeps the period's value. Null otherwise, and on
 * data without the departure counts (CIV-1010).
 */
export function thinHourHeadway(branches: ShapeProperties[], hour: number, trunk: number): number | null {
  const counted = branches.filter(b => !isLimitedBranch(b));
  if (counted.length === 0 || !counted.every(b => b.departuresByHour)) return null;
  // CIV-3853: an hour isn't thin when the direction's main stretch runs more than a few trips in it. A row's own count can
  // miss trips its stretch carries: TTC 123's Long Branch row is a feature with no midday trips while its stretch runs
  // every 10, so the tails alone read 3 an hour and the chart said 20 all midday.
  if (mainStretchTripsInHour(counted, hour) > THIN_HOUR_MAX_DEPARTURES) return null;
  if (!counted.every(b => headwayInHour(b, hour) == null || (b.departuresByHour?.[hour] ?? Infinity) <= THIN_HOUR_MAX_DEPARTURES)) return null;
  const departures = totalDepartures(counted.map(b => b.departuresByHour?.[hour]));
  if (departures === 0) return null;
  const own = minutesPerTrip(departures);
  return own >= 2 * trunk ? Math.round(own) : null;
}

/**
 * Shared-stretch cadence for a direction's branches (CIV-82), from the SAME per-stop pass the map
 * overlay draws with (sharedStretchStopPass): this direction's worst filter value over the
 * stops that qualify (both directions passing) under the active filter (every stop with a value on both sides when no
 * filter is set). So the card never shows a stretch the map does not draw, or a better N than its
 * worst drawn stop. Null when no stop qualifies (the card then keeps its Combined estimate).
 * `agencyFeatures` is the agency's whole feature list (stops, the pooled carrier, the opposite
 * direction).
 */
export function sharedStretchHeadway(
  agencyFeatures: readonly GeoJSON.Feature[] | undefined,
  branches: ShapeProperties[],
  period: TimePeriod,
  maxHeadway: number,
): { headway: number; stopIds: string[] } | null {
  if (!agencyFeatures || branches.length === 0) return null;
  // The card holds shallow copies of the agency features' properties; their stopOrder arrays
  // are the originals, so they identify the features.
  const wanted = new Set<unknown>(branches.map(b => b.stopOrder).filter(Boolean));
  const routeFeatures = agencyFeatures.filter(f => wanted.has((f.properties as any)?.stopOrder));
  if (routeFeatures.length === 0) return null;
  let worst: number | null = null;
  const stopIds = new Set<string>();
  for (const { feature, ranges, ownValues } of sharedStretchStopPass(routeFeatures, agencyFeatures, period, maxHeadway, { includePassing: true })) {
    // A direction run as one pattern has no branches to combine: no "Shared stretch" row there.
    if (!(feature.properties as any)?.sharedStretches?.length) continue;
    const stopOrder = (feature.properties as unknown as ShapeProperties).stopOrder ?? [];
    for (const [from, to] of ranges) {
      for (let i = from; i <= to; i++) {
        // This direction's own value: the card row sits under the direction's heading.
        const v = ownValues.get(i);
        if (v == null) continue;
        worst = worst == null ? v : Math.max(worst, v);
        stopIds.add(stopOrder[i]);
      }
    }
  }
  return worst == null ? null : { headway: worst, stopIds: [...stopIds] };
}

/**
 * CIV-514: whether part of a route that misses the filter still qualifies, by the same per-stop pass that draws the
 * map's shared-stretch overlay for failing routes (failingRouteSharedRanges), so the card's note and the map agree.
 * `directions` are the card's copies of the route's features; their stopOrder arrays identify the features. CIV-1251: the
 * directions whose shared stretch qualifies, from the same pass, so the card's one line can name a single direction.
 */
export function routePartMeetsFilter(
  agencyFeatures: readonly GeoJSON.Feature[] | undefined,
  directions: ShapeProperties[],
  period: TimePeriod,
  maxHeadway: number,
): number[] {
  if (!agencyFeatures || directions.length === 0) return [];
  const wanted = new Set<unknown>(directions.map(d => d.stopOrder).filter(Boolean));
  const routeFeatures = agencyFeatures.filter(f => wanted.has((f.properties as any)?.stopOrder));
  const passing = failingRouteSharedRanges(routeFeatures, agencyFeatures, period, maxHeadway).filter(r => r.ranges.length > 0);
  return [...new Set(passing.map(r => (r.feature.properties as { directionId?: number } | null)?.directionId ?? 0))].sort();
}

/**
 * CIV-5368 (Ryan, 2026-12-13, picked 1): the shorter end of a direction's Shared stretch range where its trips come unevenly:
 * combined_frequency's reading of the main stretch's departures in the period (stretchMeta.main.pooled, read by the pipeline
 * with the same pooledReadingInWindow), where it is below the line's figure (TTC 504 King, Midday: 3 beside every 5). Null
 * where it isn't, or where the release has no such reading.
 */
export function sharedStretchUnevenLow(group: { realTier: readonly ShapeProperties[] }, period: TimePeriod, headway: number): number | null {
  if (period === 'all' || period === 'overnight') return null;
  const pooled = mainStretchData(group.realTier)?.pooled?.[period as PeriodKey];
  return pooled != null && pooled >= 1 && pooled < Math.round(headway) ? pooled : null;
}
