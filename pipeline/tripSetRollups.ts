/**
 * The direction and route rollups (frequency focus step 3, `_reports/step3-tripsets-spec.md`): a direction's
 * values from its stretches (rollupDirection, D1 and D3) and a route's from its directions (rollupRoute, rule 1).
 * Split out of tripSets.ts (CIV-4127); the code is unchanged.
 */
import { NIGHT_GRADES } from '../shared/nightService.js';
import { PERIOD_COVERAGE_MAX_HEADWAY } from '../shared/periodEligibility.js';
import { edgeWaitFailMask } from '../shared/edgeWaits.js';
import { DEFAULT_CRITERIA } from './defaults.js';
import { ALL_DAY_MIN_COVERAGE, MIN_SCHEDULE_DEPARTURES } from './scheduleShapeRules.js';
import { computeHeadwayStats } from './headwayStats.js';
import { ALL_DAY_MIDDAY_MAX_WAIT, MIDDAY_READING_MAX_WAIT } from '../shared/worstDirection.js';
import { departuresInWindow, computeResearchFrequentService, forCrossMidnightWindow, hasSustainedFrequentService, isSparseOvernightWindow, isSustainedHeadway, medianHeadwayInWindow } from './headway-utils.js';
import { headlineTrunk, trunkLongEnough } from './pieces.js';
import { directionNightVerdict, directionNightValue } from './stretchNight.js';
import { type StretchPeriodEdge, periodEdge, periodPartialEdge, periodOneGap, periodLongGaps, periodWaitAcross, edgeOnlyReading, type StretchPeriodGap } from './periodEdges.js';
import { type StretchPeriod, stretchFilterValue, periodEdgeWithEdgeWaits, runsThroughPeriod, stretchPeriods, READ_WINDOWS, type ReadKey } from './stretchPeriods.js';
import type { DirectionStretches, Stretch } from './tripSets.js';
import type { DayType } from '../shared/rules/days.js';

export interface DirectionRollup {
  period: Record<ReadKey, {
    value: number | null; coverage: number | null; sustained: boolean | null; sustainedMid: boolean | null; mainValue: number | null;
    /** The main stretch's best reading for the range's low end: its typical gap when uneven (#1142), else mainValue. */
    mainLow: number | null;
    /**
     * #1775: when CIV-1959 B1 read the value from the trunk alone, the slowest counting branch's value (rule 3's range
     * high end), leaving out a tail whose reading is only its wait to the period's edge (#1749) or is over an hour
     * (PERIOD_COVERAGE_MAX_HEADWAY, CIV-3080); otherwise null.
     */
    branchValue?: number | null;
    /** The direction value comes from a counting stretch whose value is one gap (isOneGapPeriod). */
    oneGap: boolean;
    /**
     * Step 5a filter value: the worst counting stretch, each read as the tile rule reads a row
     * (steady with a full-window wait of PERIOD_COVERAGE_MAX_HEADWAY or less: its headway; else its
     * wait). null: the main stretch runs only stray or part-day trips in the period (no departure on
     * one side of its midpoint), so the direction has no regular cadence there.
     */
    filterValue: number | null;
    /**
     * CIV-1579 shadow: the main stretch's own filter value (stretchFilterValue), gated as filterValue
     * is (the main stretch counts, runs through the period, not a sparse overnight), and only when the
     * main stretch is at least PIECE_PARAMS.minStops stops and PIECE_PARAMS.minKm long, the
     * branch minimum (Ryan, 2026-11-15). Nothing reads it yet.
     */
    trunkFilterValue: number | null;
    /** CIV-238: the public grades the main stretch's first or last wait breaks in the period (shared/edgeWaits.ts); 0 = none. */
    edgeWaitFail: number;
    /** The main stretch runs through the period (departures on both sides of its midpoint). */
    runs: boolean;
    /** The main stretch has any departure in the period. A direction with none is skipped by the route (a one-way peak route). */
    hasService: boolean;
    /** #934: the main stretch's late start or early end around steady service (card wording only). */
    edge: StretchPeriodEdge | null;
    /** Narrow D6: the main stretch runs through the period, steady but for one gap inside it (card wording only). */
    gap: StretchPeriodGap | null;
    /**
     * CIV-5037 (Ryan, 2026-12-10, CIV-4831: "A card names up to two long waits"): where the main stretch runs through the period
     * steady but for two long waits, its usual wait and both (shorter first). Card words only, kept apart from `gap` so no
     * number that reads `gap` changes. Null otherwise, and where either wait is over PERIOD_COVERAGE_MAX_HEADWAY (CIV-2171).
     */
    twoGaps: { every: number; gaps: [number, number] } | null;
    /** CIV-6261: the main stretch's one long wait that starts in the period and ends after it (periodWaitAcross). Words only. */
    waitAcross: StretchPeriodGap | null;
    /**
     * #1142: the typical gap when the filter value comes from an uneven stretch (its longest wait),
     * so the card can read "every typical-worst". null otherwise.
     */
    typical: number | null;
  }>;
  night30: boolean;
  night60: boolean;
  /** CIV-1329: passes at 90, the Night Service page's loosest grade (the Overnight view stops at 60). */
  night90: boolean;
  /** #1267: the Overnight value, directionNightValue. */
  nightValue: number | null;
  /** #1267: the direction's own Overnight value (card rows): a full pass only, not on the night version alone. */
  nightDirectionValue: number | null;
  /** Passes only on the night version of the direction (part of the route, or a night path). */
  nightPartial30: boolean;
  nightPartial60: boolean;
  nightPartial90: boolean;
  /** Step 6 shadow: the all-day (6-22h) headline, the worst of the main stretch and each steady tail. */
  allDay: number | null;
  /** Step 6 shadow: the main stretch's midday wait (#899 cap input), null with no midday service. */
  middayWait: number | null;
  limitedOnly: boolean;
  /** Step 6: the #899 inputs, as worstDirection.ts reads them, on the main stretch. */
  midday: { hasReading: boolean; runs: boolean; wait: number | null };
  /** Step 6 shadow: Frequent Service (7-19 every 15, no gap) on the main stretch and every tail running then. */
  frequent: boolean;
  research: { daytime15: boolean; daytime30: boolean; extended15: boolean; extended30: boolean };
}

/** D1 and D3: the direction value is the worst counting stretch; night needs the main stretch and every tail that runs at night. */
export function rollupDirection(dIn: DirectionStretches): DirectionRollup | null {
  if (!dIn.main) return null;
  // CIV-1959 B4: pieces that exist only because of ATLAS_PIECES_BY_TRIPS (byTrips tails, listed after the others) are boundaries and
  // reading rows, not headline voters: the headline, all-day, Frequent Service and night verdicts are read as they were. B1 decides the headline.
  const d: DirectionStretches & { main: Stretch } = { ...dIn, main: dIn.main, tails: dIn.tails.some(t => t.byTrips) ? dIn.tails.filter(t => !t.byTrips) : dIn.tails };
  // CIV-1959 B1: with the switch on and a real shared core, only the trunk is read for the headline (D1's "the slower
  // branch decides" no longer applies to it). Branches keep their own rows, and the night, all-day and Frequent Service
  // verdicts still read them. No trunk (a hub): the slowest piece sets it, as before.
  const trunkOnly = d.headlineFromTrunk === true && headlineTrunk(d) != null;
  const headlinePieces: readonly Stretch[] = trunkOnly ? [d.main] : [d.main, ...d.tails];
  const main = stretchPeriods(d.main);
  const tails = d.tails.map(stretchPeriods);
  // #1072, rule 3: a tail that runs only part of a period because a sibling branch takes over the
  // same cadence from it at the main stretch (HSR 16: every 30 via Wilson until 12:10, then every 30
  // via Fiddler's Green) is read at its own spacing in that period, not at its full-window wait
  // (170), which would fail the direction though a bus comes every 30. Only when the main stretch is steady with
  // every wait within the coverage cap; the tail's trips and the siblings' are apart in time there
  // (one before the other), each has the 3 departures a value needs, and their spacing and the gap
  // at the handover pass the settled steadiness test against each other. A branch that just stops
  // (no sibling, short turns only, overlapping or slower siblings) keeps its wait. The all-day
  // value and Frequent Service are untouched.
  const handsOver = (i: number, key: ReadKey, start: number, end: number): boolean => {
    const t = tails[i][key];
    const m = main[key];
    if (!d.tailHandoverTimes || d.disconnected || !t.counts || t.coverage == null || t.coverage <= PERIOD_COVERAGE_MAX_HEADWAY) return false;
    if (m.sustained !== true || m.sustainedMid !== true || m.coverage == null || m.coverage > PERIOD_COVERAGE_MAX_HEADWAY) return false;
    const { on, off } = d.tailHandoverTimes(i);
    const inWindow = (times: readonly number[]) => departuresInWindow(times, start, end, true);
    const a = inWindow(on), b = inWindow(off);
    if (a.length < MIN_SCHEDULE_DEPARTURES || b.length < MIN_SCHEDULE_DEPARTURES) return false;
    const [first, second] = a[a.length - 1] < b[0] ? [a, b] : b[b.length - 1] < a[0] ? [b, a] : [null, null];
    if (!first || !second) return false;
    const everyA = medianHeadwayInWindow(a, start, end, MIN_SCHEDULE_DEPARTURES, true);
    const everyB = medianHeadwayInWindow(b, start, end, MIN_SCHEDULE_DEPARTURES, true);
    if (everyA == null || everyB == null || everyA <= 0 || everyB <= 0) return false;
    const near = (x: number, y: number) => isSustainedHeadway([x], y) && isSustainedHeadway([y], x);
    return near(everyA, everyB) && near(second[0] - first[first.length - 1], everyA) && near(second[0] - first[first.length - 1], everyB);
  };
  // A tail that hands over is read at its own steady spacing, not left out: the slower branch
  // still decides (D1), so the main stretch's cadence never stands in for a slower branch.
  const turnTaking = (p: StretchPeriod): StretchPeriod => ({ ...p, coverage: p.headway });
  const handover = Object.fromEntries(READ_WINDOWS.map(({ key, start, end }) => [key, d.tails.map((_, i) => handsOver(i, key, start, end))])) as Record<ReadKey, boolean[]>;
  const period = {} as DirectionRollup['period'];
  for (const window of READ_WINDOWS) {
    const { key } = window;
    const counting = [main[key], ...(trunkOnly ? [] : tails.map((t, i) => (handover[key][i] ? turnTaking(t[key]) : t[key])))].filter(p => p.counts && p.value != null);
    period[key] = {
      value: counting.length > 0 ? Math.max(...counting.map(p => p.value!)) : null,
      coverage: counting.length > 0 ? Math.max(...counting.map(p => p.coverage ?? 0)) : null,
      sustained: counting.length > 0 ? counting.every(p => p.sustained === true) : null,
      sustainedMid: counting.length > 0 ? counting.every(p => p.sustainedMid === true) : null,
      // The worst counting stretch sets the value; it is one gap when that stretch's is.
      oneGap: counting.length > 0 && counting.some(p => p.oneGap && p.value === Math.max(...counting.map(c => c.value!))),
      mainValue: main[key].counts ? main[key].value : null,
      mainLow: !main[key].counts ? null : main[key].uneven ? main[key].headway : main[key].value,
      branchValue: !trunkOnly ? null : (() => {
        const branches = tails.map((t, i) => (handover[key][i] ? turnTaking(t[key]) : t[key]))
          // CIV-3080: a branch over an hour stays on its own row and never stretches the range (Ryan on RTD 31, CIV-2232:
          // "For the branch we wouldn't show 10-71"; the card reads "every 10" with the branch on its own line).
          .filter((p, i) => p.counts && p.value != null && p.value <= PERIOD_COVERAGE_MAX_HEADWAY
            && !edgeOnlyReading(d.tails[i].times, window.start, window.end, p));
        return branches.length > 0 ? Math.max(...branches.map(p => p.value!)) : null;
      })(),
      filterValue: null,
      trunkFilterValue: null,
      edgeWaitFail: 0,
      typical: null,
      runs: false,
      hasService: false,
      edge: null,
      gap: null,
      twoGaps: null,
      waitAcross: null,
    };
  }
  // CIV-1579: a trunk shorter than a branch may be (5 stops, 1 km) has no trunk value.
  const trunkReadable = trunkLongEnough(d.main);
  // Step 5a: the filter value and whether the direction runs, per period (and per CIV-2013 chart window).
  for (const { key, start, end } of READ_WINDOWS) {
    const runs = runsThroughPeriod(d.main.times, start, end, main[key].sustained);
    const filterOf = stretchFilterValue;
    // #961: a sparse overnight window (#897: three departures around a hole of hours) has no
    // value at the row, so it gives none here either; the card would otherwise print its full-
    // window wait as "every N" (MBTA 23 Sunday overnight to Ashmont: every 196). A sparse main
    // stretch leaves the direction without a value, a sparse tail drops out.
    const sparse = (s: Stretch | null | undefined) => s != null && key === 'overnight' && isSparseOvernightWindow(s.times);
    // CIV-4165 (Ryan, 2026-12-06: "main shared stretch should be treated as one and then branches as another where they
    // split off from main stretch"): with a real shared core (B1's trunk), the filter value reads the trunk alone, as the
    // headline does; each branch keeps its own row and colour. No trunk (a hub): every piece, the slowest decides (#1665).
    // The branches stay in `pieces` so a branch row keeps its own "until HH:MM" (tailEdge, below); they just don't count.
    const pieces = [d.main, ...d.tails]
      .map((st, i) => ({ st, stretch: (i === 0 ? 'main' : i - 1) as 'main' | number, p: i === 0 ? main[key] : handover[key][i - 1] ? turnTaking(tails[i - 1][key]) : tails[i - 1][key] }))
      .filter(({ st, p }, i) => p.counts && (i === 0 ? runs && !sparse(d.main) : !sparse(st)));
    // #1749 (Ryan, 2026-11-23, overrides CIV-1241): a tail whose reading is only its wait to the period's edge (it ends or starts partway, so its
    // coverage is over PERIOD_COVERAGE_MAX_HEADWAY while every gap inside is not) leaves the route's value to the pieces
    // that run on: 504C's replacement bus ends at 0:53 in Late (to 2 AM) and read 61 for the whole route. A handover tail (#1072)
    // still counts. Its row keeps its "until 0:53" (edgeOnly, below).
    const isEdgeOnly = ({ st, stretch, p }: (typeof pieces)[number]) => stretch !== 'main' && !handover[key][stretch] && edgeOnlyReading(st.times, start, end, p);
    const countingStretches = pieces.filter(c => !isEdgeOnly(c) && (!trunkOnly || c.stretch === 'main'));
    // With a trunk, every branch is left out of the value, so any branch may name its own edge on its row, not only an
    // edge-only one; the one with an edge whose wait is longest names it.
    // A branch read as its own setter would have been (CIV-3694 edge waits included), so it says what it said when it set the value.
    const tailEdgeOf = (c: (typeof pieces)[number]) => (trunkOnly ? periodEdgeWithEdgeWaits : periodEdge)(c.st.times, start, end, filterOf(c.p));
    const edgeOnly = pieces.filter(c => (trunkOnly ? c.stretch !== 'main' && tailEdgeOf(c) != null : isEdgeOnly(c)))
      .reduce<(typeof pieces)[number] | null>((worst, c) => (worst == null || (filterOf(c.p) ?? 0) > (filterOf(worst.p) ?? 0) ? c : worst), null);
    const counting = countingStretches.map(c => c.p);
    const values = counting.map(filterOf).filter((v): v is number => v != null);
    period[key].runs = runs;
    period[key].hasService = departuresInWindow(d.main.times, start, end, true).length > 0;
    period[key].filterValue = runs && !sparse(d.main) && values.length > 0 ? Math.max(...values) : null;
    period[key].trunkFilterValue = runs && !sparse(d.main) && main[key].counts && trunkReadable ? filterOf(main[key]) : null;
    period[key].edgeWaitFail = key === 'overnight' ? 0 : edgeWaitFailMask([...new Set(forCrossMidnightWindow([...d.main.times], end))].sort((a, b) => a - b), start, end);
    const setterAt = period[key].filterValue == null ? undefined : countingStretches.find(c => filterOf(c.p) === period[key].filterValue);
    const setter = setterAt?.p;
    period[key].typical = setter?.uneven && setter.headway != null && setter.headway < period[key].filterValue! ? setter.headway : null;
    // An uneven period's card reads its range, not an edge or one-gap wording.
    const uneven = period[key].typical != null;
    // CIV-1241 (Ryan, 2026-11-01): the edge is read on the stretch that sets the filter value, so a
    // branch that runs steadily and then stops (settled rule 3 keeps its full-window wait: AC
    // Transit 22 Sunday midday, every 30 until 12:12, 168) reads "every 30 until 12:12" from the
    // same reading as a main stretch's early end.
    // CIV-1248 (Ryan, 2026-11-01): a period the main stretch covers only part of reads the partial
    // edge of every stretch that starts or ends in it, and the slowest decides (D1), as the filter
    // value's setter does: TTC 110 Sunday AM's trunk runs every 15 from 7:52, its branches every 30.
    // The filter value stays null there (D8).
    const partial = () => headlinePieces
      .map((st, i) => ({ edge: periodPartialEdge(st.times, start, end), stretch: (i === 0 ? 'main' : i - 1) as 'main' | number }))
      .filter((c): c is { edge: StretchPeriodEdge; stretch: 'main' | number } => c.edge != null)
      .reduce<{ edge: StretchPeriodEdge; stretch: 'main' | number } | null>((worst, c) => (worst == null || c.edge.every > worst.edge.every ? c : worst), null);
    // #1276: name the stretch, so the card puts the words on that stretch's row.
    if (uneven) period[key].edge = null;
    else if (runs) {
      // CIV-3694: the setter's edge words also fire where its edge wait fails the value's grade (the filter's mask).
      const edge = periodEdgeWithEdgeWaits((setterAt?.st ?? d.main).times, start, end, period[key].filterValue);
      // #1749: where the pieces that set the value have no edge, the slowest tail left out for its wait to the edge still names
      // when it stops or starts, on its own row (#1276), as it did when it set the value (CIV-1241's words, unchanged).
      const tailEdge = !edge && edgeOnly ? tailEdgeOf(edgeOnly) : null;
      period[key].edge = edge ? { ...edge, stretch: setterAt?.stretch ?? 'main' } : tailEdge && { ...tailEdge, stretch: edgeOnly!.stretch };
    } else {
      const slowest = partial();
      // CIV-1248 follow-up (Ryan, 2026-11-01): a branch that runs the whole period counts too, so
      // the direction never reads a faster spacing than one of its branches (TTC 110 Sunday AM
      // southbound: the trunk every 15 from 8:07, Kipling every 30 through the period). The branch's
      // own late start or early end is read as its row's is (CIV-1251); with none, there is no edge.
      const slowerThrough = slowest && headlinePieces
        .map((st, i) => ({ st, own: i === 0 ? main[key] : tails[i - 1][key], stretch: (i === 0 ? 'main' : i - 1) as 'main' | number }))
        .filter(c => c.own.counts && c.own.headway != null && c.own.headway > slowest.edge.every && runsThroughPeriod(c.st.times, start, end, c.own.sustained))
        .reduce<{ own: StretchPeriod; st: Stretch; stretch: 'main' | number } | null>((worst, c) => (worst == null || c.own.headway! > worst.own.headway! ? c : worst), null);
      if (slowerThrough) {
        const edge = slowerThrough.own.uneven ? null : periodEdge(slowerThrough.st.times, start, end, stretchFilterValue(slowerThrough.own));
        period[key].edge = edge && { ...edge, stretch: slowerThrough.stretch };
      } else period[key].edge = slowest && { ...slowest.edge, stretch: slowest.stretch };
    }
    // #1888: an end (or start) at the main stretch's measuring stop is for part of the route where enough trips for a
    // schedule run on past it without serving that stop. Words only: no figure changes.
    const read = period[key].edge;
    if (read?.stretch === 'main' && (d.tripsPastWithoutStop?.(read, start, end) ?? 0) >= MIN_SCHEDULE_DEPARTURES) period[key].edge = { ...read, partOfRoute: true };
    // Only where the settled checks count the period as running: a big-gap period that does not
    // run (TTC 504 overnight, 169 minutes against a typical 5) keeps "Irregular".
    period[key].gap = runs && !uneven && !period[key].edge ? periodOneGap(d.main.times, start, end) : null;
    const long = runs && !uneven && !period[key].edge && !period[key].gap ? periodLongGaps(d.main.times, start, end) : null;
    period[key].waitAcross = runs && !uneven ? periodWaitAcross(d.main.times, start, end) : null;
    period[key].twoGaps = long?.gaps?.length === 2 && long.gap <= PERIOD_COVERAGE_MAX_HEADWAY
      ? { every: long.every, gaps: [Math.min(...long.gaps), Math.max(...long.gaps)] } : null;
  }
  // D3 with the D8 midpoint test: a tail runs at night only when it has departures on both sides
  // of the window's midpoint. One that only starts its day inside the window (CTA 20's downtown
  // loop at 4:47 and 4:57) or only ends it there does not run at night, and drops out.
  const v30 = directionNightVerdict(d, 30);
  const v60 = directionNightVerdict(d, 60);
  // CIV-1329: the 90 grade, for the Night Service page only (Ryan, 2026-11-04).
  const v90 = directionNightVerdict(d, NIGHT_GRADES[NIGHT_GRADES.length - 1]);
  // Step 6 shadow values. Tails count when they run steadily through some daytime period.
  // Tails that run steadily through midday are all-day branches; a peak-only tail (CTA 9's Beverly
  // tail, a 313-minute midday hole) is limited and takes no part in the all-day value or Frequent.
  // The all-day value reads like phase 2's headline (computeHeadwayStats over the day's grading
  // window, 07-22 or Sunday 09-21), not the 4x dominant-gap check: one 32-minute evening gap on an
  // every-7 trunk (LA Metro 51) must not void the route's all-day value.
  const dayType = d.key.slice(d.key.lastIndexOf('::') + 2) as DayType;
  const grading = (DEFAULT_CRITERIA.dayTypes[dayType] ?? DEFAULT_CRITERIA.dayTypes.Weekday!).timeWindow;
  // Phase 2's overnight fallback: a main stretch with under two departures in the grading window
  // is a night route, read over all its departures. Its branches are judged overnight, where it
  // runs, so the slower branch decides as by day (TTC 300: the Bloor trunk every 8, its branches
  // every 15 and 16).
  const overnightFallback = d.main.times.filter(x => x >= grading.start && x <= grading.end).length < 2;
  // By day a branch takes part in the all-day value and Frequent Service only when it runs at
  // midday and across the all-day window by #720's coverage test (its own departures span at least
  // ALL_DAY_MIN_COVERAGE of the grading window). A part-day branch still sets its own periods (D1),
  // not the all-day value: TTC 76B (every 30 at midday), SEPTA T3's 12-trip Darby branch.
  const spansWindow = (st: Stretch) => {
    const t = st.times.filter(x => x >= grading.start && x <= grading.end);
    return t.length >= 2 && (Math.max(...t) - Math.min(...t)) / (grading.end - grading.start) >= ALL_DAY_MIN_COVERAGE;
  };
  // CIV-4405: a thin part of the main stretch never sets the route's figure ("The route's figure stays the busier part's"),
  // so it takes no part in the all-day value or Frequent Service either (cttransit 52 Saturday read its thin end's 60, not 30).
  const allDayTails = d.tails.filter((t, i) => !t.thin && (overnightFallback
    ? tails[i].overnight.countsSettled
    : tails[i].midday.countsSettled && spansWindow(t)));
  const allDayOf = (st: Stretch) => {
    // Phase 2's overnight fallback: with fewer than two departures in the window (a night route),
    // the stretch reads all of its departures.
    let t = st.times.filter(x => x >= grading.start && x <= grading.end);
    if (t.length < 2) t = [...st.times];
    return t.length >= 2 ? Math.round(computeHeadwayStats(t).median) : null;
  };
  const allDays = [d.main, ...allDayTails].map(allDayOf);
  // The #899 rule unchanged, on main's input (the direction's best-served stop over every trip,
  // midday899): a midday reading with a wait under three hours, or a wait of at most
  // ALL_DAY_MIDDAY_MAX_WAIT, means the direction runs at midday (GO 88 Saturday: 90 and 95 at
  // Durham College, though 182 at King St on the local main stretch).
  const middayWait = d.midday899 ? d.midday899.wait : main.midday.coverage;
  const middayHasReading = (d.midday899 ? d.midday899.hasReading : main.midday.headway != null) && middayWait != null && middayWait < MIDDAY_READING_MAX_WAIT;
  const middayRuns = middayHasReading || (middayWait != null && middayWait <= ALL_DAY_MIDDAY_MAX_WAIT);
  // Limited (#720): a direction whose main stretch does not run at midday by that rule has no
  // all-day value: rush-hour-only (OC Transpo 226) or evening-only service, and a median that
  // steps over a 5-hour midday hole (CTA 108: every 20 at the peaks) is not every N all day. Read
  // from the stretch, not phase 2's per-shape class, which a feed giving each trip its own shape
  // (CapMetro 7, every 16 all day) defeats. Phase 2's overnight fallback is the one exception: a
  // night route with under two main-stretch departures in the grading window has no midday by
  // design and keeps its value (TTC 300, 336, 337).
  const limitedOnly = !overnightFallback && !middayRuns;
  const frequentStretches = [d.main, ...allDayTails];
  const researchOf = frequentStretches.map(st => computeResearchFrequentService([...st.times]));
  return {
    period, night30: v30 !== 'fail', night60: v60 !== 'fail', night90: v90 !== 'fail', nightValue: directionNightValue(d), nightDirectionValue: directionNightValue(d, true), nightPartial30: v30 === 'partial', nightPartial60: v60 === 'partial', nightPartial90: v90 === 'partial',
    allDay: !limitedOnly && allDays.every(v => v != null) ? Math.max(...(allDays as number[])) : null,
    limitedOnly,
    middayWait,
    midday: { hasReading: middayHasReading, runs: middayRuns, wait: middayWait },
    frequent: frequentStretches.every(st => hasSustainedFrequentService([...st.times])),
    research: {
      daytime15: researchOf.every(r => r.daytime15), daytime30: researchOf.every(r => r.daytime30),
      extended15: researchOf.every(r => r.extended15), extended30: researchOf.every(r => r.extended30),
    },
  };
}

export interface RouteRollup {
  period: Record<ReadKey, {
    value: number | null; coverage: number | null; range: [number, number] | null;
    /** Step 5a filter value: every direction's filterValue, the worst; null when any has none. */
    filterValue: number | null;
    /** CIV-1579 shadow: every serving direction's trunkFilterValue, the worst; null when any has none. Nothing reads it yet. */
    trunkFilterValue: number | null;
    /** CIV-238: the public grades the main stretch's first or last wait breaks in the period (shared/edgeWaits.ts); 0 = none. */
    edgeWaitFail: number;
    /** At least one direction runs through the period ("All" for that period still draws the route). */
    runs: boolean;
  }>;
  night30: boolean;
  night60: boolean;
  /** CIV-1329: every direction passes at 90, the Night Service page's loosest grade. */
  night90: boolean;
  /** #1267: the Overnight value, the worst direction's night value; null when any has none. */
  nightValue: number | null;
  /** The route qualifies only on the night version of some direction: drawn on the part it runs. */
  nightPartial30: boolean;
  nightPartial60: boolean;
  nightPartial90: boolean;
  /** Step 6 shadow: worst direction's all-day headline; null when any direction has none. */
  /** Some direction is limited (#720): its main stretch does not run at midday (rollupDirection). */
  limited: boolean;
  allDay: number | null;
  /** Step 6 shadow: worst direction's midday wait (the #899 cap); null when any direction has no midday service. */
  middayWait: number | null;
  /** Step 6: the #899 midday cap over the route's directions (only with two or more); null: no cap. */
  middayCap: number | null;
  frequent: boolean;
  research: { daytime15: boolean; daytime30: boolean; extended15: boolean; extended30: boolean };
}

/**
 * Rule 1: the route value is the worst direction, and a direction with no value (no stretch data,
 * or no regular cadence in the period) leaves the route with none: never one direction alone.
 * The range (D1, display only) runs from the worst direction's main stretch to the route value,
 * null when they agree. Night: every direction the route runs by day must pass. `dirs` holds one
 * entry per direction the route runs by day, null where it has no stretch data.
 */
export function rollupRoute(dirs: readonly (DirectionRollup | null)[]): RouteRollup {
  const period = {} as RouteRollup['period'];
  const known = dirs.filter((d): d is DirectionRollup => d != null);
  const complete = dirs.length > 0 && known.length === dirs.length;
  for (const { key } of READ_WINDOWS) {
    // A direction read without the chart windows (a hand-built rollup) leaves the route without them.
    if (known.some(d => d.period[key] == null)) continue;
    const values = known.map(d => d.period[key].value);
    const value = complete && values.every(v => v != null) ? Math.max(...(values as number[])) : null;
    const mains = known.map(d => d.period[key].mainLow).filter((v): v is number => v != null);
    const coverages = known.map(d => d.period[key].coverage);
    const low = mains.length === known.length && mains.length > 0 ? Math.max(...mains) : null;
    // A direction with no departure at all in the period does not run in it and is skipped (a
    // one-way peak route: CTA 134 runs only outbound in the PM); one whose departures are only
    // stray or part-day trips leaves the route with no value (rule 3).
    const serving = known.filter(d => d.period[key].hasService);
    const filterValues = serving.map(d => d.period[key].filterValue);
    const trunkValues = serving.map(d => d.period[key].trunkFilterValue);
    // #1775 (CIV-2232, Ryan 2026-11-24: "every 10–30"): rule 3's range runs from the main stretch to the slowest branch. When
    // the trunk set the headline (B1), the branch's value is not in it, so the range's high end reads the slowest branch.
    const branches = known.map(d => d.period[key].branchValue).filter((v): v is number => v != null);
    const high = value != null && branches.length > 0 ? Math.max(value, ...branches) : value;
    // #1902 (CIV-3113; consistency pick by the manager inside CIV-3080, matching the route list): when a branch sets the high
    // end, the low end is the trunk's value, as the list reads it ("every 10–30" for TTC 102 midday). An uneven trunk's
    // typical gap (#1142) stays on the main stretch's row ("every 5–10"), so one range never mixes the two readings.
    const rangeLow = high != null && value != null && high > value ? value : low;
    period[key] = {
      value,
      coverage: value != null && coverages.every(v => v != null) ? Math.max(...(coverages as number[])) : null,
      range: high != null && rangeLow != null && rangeLow !== high ? [Math.min(rangeLow, high), high] : null,
      filterValue: complete && serving.length > 0 && filterValues.every(v => v != null) ? Math.max(...(filterValues as number[])) : null,
      trunkFilterValue: complete && serving.length > 0 && trunkValues.every(v => v != null) ? Math.max(...(trunkValues as number[])) : null,
      // A route fails a grade any serving direction's edge wait breaks (the worst direction decides, as everywhere).
      edgeWaitFail: serving.reduce((m, d) => m | d.period[key].edgeWaitFail, 0),
      runs: known.some(d => d.period[key].runs),
    };
  }
  return {
    period,
    night30: complete && known.every(d => d.night30),
    night60: complete && known.every(d => d.night60),
    night90: complete && known.every(d => d.night90),
    nightValue: complete && known.every(d => d.nightValue != null) ? Math.max(...known.map(d => d.nightValue!)) : null,
    nightPartial30: complete && known.every(d => d.night30) && known.some(d => d.nightPartial30),
    nightPartial60: complete && known.every(d => d.night60) && known.some(d => d.nightPartial60),
    nightPartial90: complete && known.every(d => d.night90) && known.some(d => d.nightPartial90),
    // A limited direction (#720) has no all-day value, so neither has its route: every direction
    // must run all day (#899), and the other direction alone never passes for it.
    limited: known.some(d => d.limitedOnly),
    allDay: complete && known.every(d => d.allDay != null) ? Math.max(...known.map(d => d.allDay!)) : null,
    middayWait: complete && known.every(d => d.middayWait != null) ? Math.max(...known.map(d => d.middayWait!)) : null,
    middayCap: (() => {
      // #899 as worstDirection.ts applies it: some directions run at midday and some do not, the
      // route fails every all-day threshold; all run, it is capped at the longest wait of those
      // with no midday reading; none run (a peak-only route), no cap.
      if (!complete || known.length < 2) return null;
      const runs = known.map(d => d.midday.runs);
      if (runs.some(Boolean) && !runs.every(Boolean)) return Infinity;
      if (!runs.every(Boolean)) return null;
      const caps = known.filter(d => !d.midday.hasReading).map(d => d.midday.wait).filter((v): v is number => v != null);
      return caps.length > 0 ? Math.max(...caps) : null;
    })(),
    frequent: complete && known.every(d => d.frequent),
    research: {
      daytime15: complete && known.every(d => d.research.daytime15), daytime30: complete && known.every(d => d.research.daytime30),
      extended15: complete && known.every(d => d.research.extended15), extended30: complete && known.every(d => d.research.extended30),
    },
  };
}
