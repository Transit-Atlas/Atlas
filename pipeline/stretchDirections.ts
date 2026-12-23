/**
 * The direction trip-set selector (frequency focus step 3, `_reports/step3-tripsets-spec.md`):
 * directionStretches splits one route direction day into its main stretch and tails and reads each
 * at its middle stop. Moved out of tripSets.ts (CIV-4126); the types it builds stay there.
 *
 * Pure: no I/O and no feature access.
 */
import { MINUTES_PER_DAY, type PeriodKey } from '../shared/config.js';
import { MIN_SCHEDULE_DEPARTURES } from './scheduleShapeRules.js';
import { totalDepartures } from '../shared/combinedService.js';
import { forCrossMidnightWindow, isSustainedHeadway, medianHeadwayInWindow, HEADLINE_MIN_DEPARTURES, nightServiceDepartureTimes, keepingStartUpTrips } from './headway-utils.js';
import { LEGACY_PIECE_MINIMUM, THIN_PART } from './pieceParams.js';
import { isRegularPieceInPeriod, piecesByTripsFromEnv, pieceMinimum } from './pieces.js';
import { SAME_TERMINAL_METERS } from './featureDedupe.js';
import { EARTH_RADIUS_KM } from '../shared/rules/limits.js';
import { DAYTIME_PERIOD_KEYS, PERIOD_KEYS } from '../shared/rules/periods.js';
import { periodSustainedMid, stretchPeriods, tripsFormSchedule, PERIOD_WINDOWS } from './stretchPeriods.js';
import { stopPeriodReads, type TripVisit, type DirectionTrip, type Stretch, type DirectionStretches } from './tripSets.js';

/** A short turn (stops all on a longer regular pattern) under this share of trips is a variant (the spec's regular-pattern share). */
export const SHORT_TURN_MIN_SHARE = 0.2;

type Coord = [lat: number, lon: number];

function km(a: Coord, b: Coord): number {
  const p = Math.PI / 180;
  const x = (b[1] - a[1]) * p * Math.cos(((a[0] + b[0]) / 2) * p);
  const y = (b[0] - a[0]) * p;
  return EARTH_RADIUS_KM * Math.hypot(x, y);
}

function runKm(stops: readonly string[], stopCoord: (stopId: string) => Coord | undefined): number | null {
  let total = 0;
  for (let i = 1; i < stops.length; i++) {
    const a = stopCoord(stops[i - 1]);
    const b = stopCoord(stops[i]);
    if (!a || !b) return null;
    total += km(a, b);
  }
  return total;
}

/** D2: the stretch's stops served by more than half of the trips serving any of them, index floor(n / 2).
 * CIV-6060 (#1873): among those, a stop some trip passes by alone (it serves the stops either side of it but not it)
 * is left out while another stop remains: TTC 133 southbound read at 11597, which the version without Centenary
 * Hospital skips, so the AM peak, run only by that version, had no figure though a bus came every 12 min.
 * `barred`: stops a move never lands on, as trips end there (CIV-6794). */
export function middleStop(stops: readonly string[], tripSequences: readonly (readonly string[])[], barred: ReadonlySet<string> = new Set()): string {
  const ids = new Set(stops);
  const servingSeqs = tripSequences.filter(seq => seq.some(id => ids.has(id)));
  const serving = servingSeqs.map(seq => new Set(seq));
  const majority = stops.filter(stop => serving.filter(set => set.has(stop)).length * 2 > serving.length);
  const pool = majority.length > 0 ? majority : stops;
  const mid = Math.floor(pool.length / 2);
  // CIV-6387: the middle stop unless some trip passes it by; then the nearest one no trip passes by (the earlier on a tie),
  // so the reading moves only off a skipped stop, never to the middle of a smaller pool. The new stop must be served by
  // every trip that serves the skipped one, so the move adds trips and never drops any: CCTA 86's nearest unskipped stop was
  // served by the PM trips only, and the move lost the AM figure.
  // CIV-6794 (Ryan, 2026-12-22): nor a stop where any trip ends, whose arrival nobody can board there. Metra UP-N outbound moved to
  // Winnetka, where 3 of the 7 AM peak trains end, and the New Haven Line's inbound figures to Grand Central, where all do. The middle
  // stop itself stays, as before.
  const passedBy = stopsPassedBy(stops, servingSeqs);
  const atMiddle = serving.filter(set => set.has(pool[mid]));
  for (let d = 0; d < pool.length; d++) {
    for (const i of d === 0 ? [mid] : [mid - d, mid + d]) {
      if (i < 0 || i >= pool.length || passedBy.has(pool[i])) continue;
      if (d === 0 || (!barred.has(pool[i]) && atMiddle.every(set => set.has(pool[i])))) return pool[i];
    }
  }
  return pool[mid];
}

/**
 * CIV-6060: the stretch stops some trip skips alone: it never serves the stop, and in its own stop order it goes straight from
 * the stop before to the stop after (a one-stop detour). CIV-6387: read on each trip's own order, so a loop that serves the
 * stops either side on different legs (out past one, back past the other) or a trip that serves them out of order is not
 * passing the stop by.
 */
function stopsPassedBy(stops: readonly string[], serving: readonly (readonly string[])[]): Set<string> {
  const passedBy = new Set<string>();
  for (let i = 1; i < stops.length - 1; i++) {
    const [before, stop, after] = [stops[i - 1], stops[i], stops[i + 1]];
    if (serving.some(seq => !seq.includes(stop) && seq.some((id, j) => id === before && seq[j + 1] === after))) passedBy.add(stop);
  }
  return passedBy;
}

/** The trips' distinct counted departures at `stop`, earliest first. */
function departuresAt(trips: readonly DirectionTrip[], stop: string): number[] {
  return [...new Set(trips
    .map(trip => trip.visits.find(v => v.stopId === stop))
    .filter((v): v is NonNullable<typeof v> => v != null && v.counted !== false)
    .map(v => v.minutes))].sort((x, y) => x - y);
}

/** True when the trips, read at `stop`, run steadily through at least one period (steady and on both sides of its midpoint). */
function runsSteadily(trips: readonly DirectionTrip[], stop: string, periods: readonly PeriodKey[]): boolean {
  const times: number[] = [];
  for (const trip of trips) {
    const visit = trip.visits.find(v => v.stopId === stop);
    if (visit && visit.counted !== false) times.push(visit.minutes);
  }
  // CIV-1764: the pattern pick reads Overnight as before the start-up rule, so the rule moves Overnight figures only.
  const steady = keepingStartUpTrips(() => periodSustainedMid(times));
  return periods.some(period => steady[period] === true);
}

/** The daytime periods (06:00-23:00) that shape a route's stretches; late and overnight only shape a night route's. */
const DAYTIME_PERIODS: readonly PeriodKey[] = DAYTIME_PERIOD_KEYS;
/** CIV-4405: the periods that decide a thin part (evening is left out: a line's ends often wind down early). */
const THIN_PERIODS: readonly PeriodKey[] = DAYTIME_PERIODS.filter(k => k !== 'evening');

/**
 * CIV-4405: the thin end parts of a main stretch, from each stop's per-period reads (stopPeriodReads, THIN_PERIODS). A stop is
 * thin in a period when its read is at least THIN_PART.ratio times the lowest read on the stretch that period, and thin overall
 * when thin in every period where it has a read. An end run of thin stops is split off when it is THIN_PART.minStops stops and THIN_PART.minKm long,
 * and only when the busier part left is that long too. `head` and `foot` are the stops split off at each end (0: none);
 * `middleRuns` counts thin runs in the middle, which stay as they are.
 */
export function thinEnds(
  stops: readonly string[],
  reads: ReadonlyArray<Partial<Record<PeriodKey, number | null>>>,
  kmOf: (run: readonly string[]) => number | null,
): { head: number; foot: number; middleRuns: number } {
  const thinIn = stops.map(() => 0);
  const readIn = stops.map(() => 0);
  for (const period of THIN_PERIODS) {
    const values = reads.map(r => r[period] ?? null);
    const best = values.reduce<number | null>((lo, v) => (v != null && (lo == null || v < lo) ? v : lo), null);
    if (best == null || best <= 0) continue;
    values.forEach((v, i) => {
      if (v == null) return;
      readIn[i]++;
      if (v >= THIN_PART.ratio * best) thinIn[i]++;
    });
  }
  // Thin in every period that has a read: a part thin in one period only (an extra peak overlay, service starting inside the
  // window) is not a part that runs clearly less often, and splitting it would move every other period's figure too.
  const thin = stops.map((_, i) => readIn[i] > 0 && thinIn[i] === readIn[i]);
  const big = (run: readonly string[]) => run.length >= THIN_PART.minStops && (kmOf(run) ?? 0) >= THIN_PART.minKm;
  let lead = 0;
  while (lead < stops.length && thin[lead]) lead++;
  let trail = 0;
  while (trail < stops.length - lead && thin[stops.length - 1 - trail]) trail++;
  let middleRuns = 0;
  for (let i = lead; i < stops.length - trail; i++) if (thin[i] && !thin[i - 1]) middleRuns++;
  const head = big(stops.slice(0, lead)) ? lead : 0;
  const foot = big(stops.slice(stops.length - trail)) ? trail : 0;
  if (head + foot > 0 && !big(stops.slice(head, stops.length - foot))) return { head: 0, foot: 0, middleRuns };
  return { head, foot, middleRuns };
}

/**
 * Splits one route direction day into its main stretch and tails, and reads each at its middle
 * stop. `trips` are the same trips (first visits, frequency-expanded departures included) that
 * build stopDepsByGroup for this key.
 */
export function directionStretches(
  key: string,
  trips: readonly DirectionTrip[],
  stopCoord: (stopId: string) => Coord | undefined,
  /** The trips whose departures are read at each stretch's middle stop; the shaping trips by default. */
  measureTrips: readonly DirectionTrip[] = trips,
  /**
   * 'shared': the main stretch is the stops every regular pattern serves (the daytime rule).
   * 'mostVisits': the regular pattern with the most stop visits (trips times stops), the rule the
   * daytime uses when regular patterns share no stop. The night version uses it, so a short owl
   * hop with many trips (TTC 353's 3-stop Tapscott hop) cannot become the night route.
   */
  mainBy: 'shared' | 'mostVisits' = 'shared',
  /** #1292: the main stretch's reference stop from the agency config (refStopOverrides), when it is on the main stretch. */
  mainRefStop?: string,
  /**
   * #1514: read a branch whose trips each skip a different stop or two (see below). Only for a route-direction-day an
   * agency names in branchReadCorrections: as a shared rule it changed other routes on two cloud dry runs (#1514).
   */
  poolBranchSkippers = false,
): DirectionStretches {
  const withVisits = trips.filter(trip => trip.visits.length > 0);
  const patterns = new Map<string, { stops: string[]; trips: DirectionTrip[] }>();
  for (const trip of withVisits) {
    const stops = trip.visits.map(v => v.stopId);
    const id = stops.join('>');
    const entry = patterns.get(id);
    if (entry) entry.trips.push(trip);
    else patterns.set(id, { stops, trips: [trip] });
  }
  let all = [...patterns.values()];
  if (all.length === 0) return { key, main: null, tails: [], regularPatternCount: 0, variantTripCount: 0 };
  // Regular: the pattern runs steadily through at least one period at its own middle stop (the
  // steady test plus the D8 midpoint test). Stray, part-day and garage trips fail it, whatever
  // their share of trips; a branch every 30 all day passes it (TTC 102D to Major Mackenzie, 18%).
  // Daytime service shapes the stretches: a night-only pattern (CTA 87's owl over part of the
  // route) is a variant by day, so it cannot shrink the main stretch to its own stops and leave the
  // rest of the route as tails that drop out at night. A route with no steady daytime pattern
  // (a night route) is shaped by the patterns that run steadily in any period.
  // #720's minimum evidence for a timetable, on the pattern's own trips (not phase 2's per-shape
  // class, which a feed giving each trip its own shape defeats): fewer than
  // MIN_SCHEDULE_DEPARTURES trips, or all of them within BURST_MAX_SPAN_MINUTES, is one-off or a
  // burst and never a branch; a pattern running only in one rush-hour period needs
  // MIN_PEAK_BLOCK_DEPARTURES there (TransLink 044's Dundarave Express: 15:06, 16:03, 17:07). Three
  // trips spread over the day are a schedule (GO 88C, Saturday 10:00-14:30).
  const isEligible = (p: { trips: readonly DirectionTrip[] }) => tripsFormSchedule(p.trips.map(t => t.visits[0].minutes));
  let eligible = all.filter(isEligible);
  // Two stops are one terminal when they are the same stop or within SAME_TERMINAL_METERS.
  const sameTerminal = (a: string, b: string) => {
    if (a === b) return true;
    const p = stopCoord(a), q = stopCoord(b);
    return p != null && q != null && km(p, q) * 1000 <= SAME_TERMINAL_METERS;
  };
  const steadyIn = (periods: readonly PeriodKey[]) => eligible.filter(p => runsSteadily(p.trips, p.stops[Math.floor(p.stops.length / 2)], periods));
  let regular = steadyIn(DAYTIME_PERIODS);
  const steadyByDay = regular.length > 0;
  if (regular.length === 0) regular = steadyIn(PERIOD_KEYS);
  // #1514: a branch whose trains each skip a different stop or two is split into several small
  // patterns, none steady alone, so the branch is never read and the route shows its busier trunk
  // (MBTA Providence, PM: the shared trunk every 25 while Providence trains run every 66). Here a
  // pattern that is not regular takes in the trips that serve a subset of its stops, in order,
  // between the same two end stops, when together they run steadily by day, and only when the
  // pattern reaches a branch: a run of stops long enough to be a tail (PIECE_PARAMS.minStops and
  // minKm) that no regular pattern serves. Off by default: process-core asks for it only for the
  // route-direction-days in an agency's branchReadCorrections, and uses the result only for the
  // periods named there.
  if (steadyByDay && poolBranchSkippers) {
    const regularStops = new Set(regular.flatMap(p => p.stops));
    const min = pieceMinimum();
    const reachesBranch = (p: (typeof all)[number]) => {
      let run: string[] = [];
      for (const stop of [...p.stops, null]) {
        if (stop != null && !regularStops.has(stop)) { run.push(stop); continue; }
        if (run.length >= min.minStops && (runKm(run, stopCoord) ?? 0) >= min.minKm) return true;
        run = [];
      }
      return false;
    };
    const skipsStopsOf = (v: (typeof all)[number], p: (typeof all)[number]) => {
      if (v.stops.length >= p.stops.length || v.stops[0] !== p.stops[0] || v.stops[v.stops.length - 1] !== p.stops[p.stops.length - 1]) return false;
      let i = 0;
      for (const stop of p.stops) if (stop === v.stops[i]) i++;
      return i === v.stops.length;
    };
    const regularNow = new Set(regular);
    const absorbed = new Set<(typeof all)[number]>();
    for (const p of [...all].sort((x, y) => y.trips.length - x.trips.length || y.stops.length - x.stops.length)) {
      if (regularNow.has(p) || absorbed.has(p) || !reachesBranch(p)) continue;
      const skippers = all.filter(v => v !== p && !regularNow.has(v) && !absorbed.has(v) && skipsStopsOf(v, p));
      if (skippers.length === 0) continue;
      const pooled = { stops: p.stops, trips: [...p.trips, ...skippers.flatMap(v => v.trips)] };
      if (!isEligible(pooled) || !runsSteadily(pooled.trips, p.stops[Math.floor(p.stops.length / 2)], DAYTIME_PERIODS)) continue;
      p.trips = pooled.trips;
      for (const v of skippers) absorbed.add(v);
      regular.push(p);
      regularNow.add(p);
    }
    if (absorbed.size > 0) {
      all = all.filter(v => !absorbed.has(v));
      eligible = all.filter(isEligible);
    }
  }
  // CIV-786: a pattern that takes the same trip in turn with a regular sibling is regular too. HSR 16 on
  // weekends runs via Wilson every 30 from 7:19 to 11:49, then via Fiddler's Green every 30 from 12:19:
  // the morning pattern starts inside the AM peak and stops before midday ends, so it runs steadily
  // through no period of its own, and the main stretch became all of Fiddler's Green, whose middle
  // stop has no trips before noon (no midday value). Promoted only with #1072's handover evidence, at
  // the stops the two share: same two terminals (the same trip by another road), every trip of one
  // before every trip of the other, the 3 departures a value needs on each side, and the two
  // spacings and the gap at the handover passing the settled steadiness test against each other.
  if (regular.length > 0) {
    const sameEnds = (a: readonly string[], b: readonly string[]) => sameTerminal(a[0], b[0]) && sameTerminal(a[a.length - 1], b[b.length - 1]);
    // Daytime service shapes the stretches (as steadyIn above): a pattern that takes over only at night
    // (OC Transpo 39's after-midnight Place d'Orléans routing, 00:09-02:09) stays a variant by day.
    const daytimeWindows = PERIOD_WINDOWS.filter(w => DAYTIME_PERIODS.includes(w.key));
    const runsByDay = (p: (typeof all)[number]) =>
      p.trips.filter(t => daytimeWindows.some(w => t.visits[0].minutes >= w.start && t.visits[0].minutes < w.end)).length >= MIN_SCHEDULE_DEPARTURES;
    const takesTurnsWith = (p: (typeof all)[number], q: (typeof all)[number]): boolean => {
      if (p.stops.length < 2 || q.stops.length < 2 || !runsByDay(p) || !sameEnds(p.stops, q.stops)) return false;
      const pStops = new Set(p.stops);
      const shared = q.stops.filter(stop => pStops.has(stop));
      if (shared.length === 0) return false;
      const ref = shared[Math.floor(shared.length / 2)];
      const a = departuresAt(p.trips, ref), b = departuresAt(q.trips, ref);
      if (a.length < MIN_SCHEDULE_DEPARTURES || b.length < MIN_SCHEDULE_DEPARTURES) return false;
      const [first, second] = a[a.length - 1] < b[0] ? [a, b] : b[b.length - 1] < a[0] ? [b, a] : [null, null];
      if (!first || !second) return false;
      const everyA = medianHeadwayInWindow(a, a[0], a[a.length - 1], MIN_SCHEDULE_DEPARTURES, true);
      const everyB = medianHeadwayInWindow(b, b[0], b[b.length - 1], MIN_SCHEDULE_DEPARTURES, true);
      if (everyA == null || everyB == null || everyA <= 0 || everyB <= 0) return false;
      const near = (x: number, y: number) => isSustainedHeadway([x], y) && isSustainedHeadway([y], x);
      const gap = second[0] - first[first.length - 1];
      return near(everyA, everyB) && near(gap, everyA) && near(gap, everyB);
    };
    const regularNow = new Set(regular);
    const turnTakers = eligible.filter(p => !regularNow.has(p) && regular.some(q => takesTurnsWith(p, q)));
    if (turnTakers.length > 0) regular = [...regular, ...turnTakers];
  }
  // #1256: the busiest pattern can fail the steady test only because another pattern takes alternate trips.
  // Pace 542 on weekdays runs every 30, but a 6-trip pattern from another stop takes the 7:14, 7:50, 8:25,
  // 14:02, 15:03 and 17:29 slots, so the 22-trip pattern has an hour's hole in every period and only the
  // 6-trip pattern was regular: the main stretch was its 14 stops, 10 of them served by 6 trips. MATA 30's
  // two routings each run every 4 hours, alternating. Pooled where they meet, they are one steady service,
  // so both are regular and the main stretch is the stops they share. Only when the busiest pattern is not
  // regular itself, the two end (or start) at the same terminal, the other's trips fall between the
  // busiest's first and last at their shared middle stop, and together they run steadily through a daytime
  // period that neither does alone: a branch steady on its own, or a peak-only branch beside a steady
  // all-day pattern (Pace 808), is not pooled.
  const busiestEligible = eligible.length > 0 ? eligible.reduce((x, y) => (y.trips.length > x.trips.length ? y : x)) : null;
  if (busiestEligible && !regular.includes(busiestEligible)) {
    const top = busiestEligible;
    const alternatesWithTop = (q: (typeof all)[number]): boolean => {
      if (q === top) return false;
      const qStops = new Set(q.stops);
      const shared = top.stops.filter(stop => qStops.has(stop));
      if (shared.length < 2) return false;
      const meet = sameTerminal(top.stops[top.stops.length - 1], q.stops[q.stops.length - 1]) || sameTerminal(top.stops[0], q.stops[0]);
      if (!meet) return false;
      const ref = shared[Math.floor(shared.length / 2)];
      const a = departuresAt(top.trips, ref), b = departuresAt(q.trips, ref);
      if (a.length < MIN_SCHEDULE_DEPARTURES || !b.some(t => t > a[0] && t < a[a.length - 1])) return false;
      const alone = periodSustainedMid(a), other = periodSustainedMid(b);
      const together = periodSustainedMid([...new Set([...a, ...b])].sort((x, y) => x - y));
      return DAYTIME_PERIODS.some(k => together[k] === true && alone[k] !== true && other[k] !== true);
    };
    const partners = eligible.filter(alternatesWithTop);
    if (partners.length > 0) regular = [...new Set([...regular, top, ...partners])];
  }
  // A short turn: a regular pattern whose stops all lie on a longer regular pattern shapes the
  // main stretch only when it carries a real share of the direction's trips (the spec's 20%).
  // Below it, it is a variant whose trips count where they serve: CTA 93's 7-trip Logan Square -
  // Foster turn (18%) shrank the main stretch to its own stops and its evening trips read as
  // evening service on the route, and SEPTA 66's 5-trip Cottman turn cut the trunk to 17 stops.
  // TTC 94's Wellesley pattern (half the trips) still shapes it, so the Harbord tail stays.
  // "On" a longer pattern: off it, the short turn has no run that would pass the tail test (a
  // turning loop of a stop or two at its end is not a branch: CTA 152's 8-trip Harlem turn).
  const regularSets = new Map(regular.map(p => [p, new Set(p.stops)]));
  // The short-turn share rule (SHORT_TURN_MIN_SHARE) is its own rule and keeps the 5 stop / 1 km test under B4 (Ryan decides whether 3+ steady trips replace it).
  const shortTurnMin = LEGACY_PIECE_MINIMUM;
  const liesOn = (p: (typeof regular)[number], other: (typeof regular)[number]) => {
    const on = regularSets.get(other)!;
    let run: string[] = [];
    const runs: string[][] = [];
    for (const stop of [...p.stops, null]) {
      if (stop != null && !on.has(stop)) { run.push(stop); continue; }
      if (run.length > 0) runs.push(run);
      run = [];
    }
    return runs.every(r => r.length < shortTurnMin.minStops || (runKm(r, stopCoord) ?? 0) < shortTurnMin.minKm);
  };
  const minorShortTurn = (p: (typeof regular)[number]) => p.trips.length < SHORT_TURN_MIN_SHARE * withVisits.length
    && regular.some(other => other !== p && other.stops.length > p.stops.length && liesOn(p, other));
  if (regular.some(p => !minorShortTurn(p))) regular = regular.filter(p => !minorShortTurn(p));
  // No pattern runs steadily: the most common one alone is regular.
  const busiest = (list: typeof all) => list.reduce((x, y) => (y.trips.length > x.trips.length ? y : x));
  if (regular.length === 0) regular = [busiest(all)];
  const variantTripCount = withVisits.length - totalDepartures(regular.map(p => p.trips.length));

  const tripStops = withVisits.map(trip => trip.visits.map(v => v.stopId));
  // CIV-6794: the stops a measuring stop never moves to. On the main stretch, any stop where some trip ends (Ryan's rule, "a route's middle
  // stop"); on a branch, only one every trip just arrives at. Metro-North's Harlem Line past North White Plains stays at Mt Kisco: at
  // Katonah, with one train fewer from 11 PM, it lost its 66-minute wait and the line passed the 60-minute filter.
  const tripEnds = new Set(withVisits.flatMap(trip => trip.visits.filter(v => v.final === true).map(v => v.stopId)));
  const left = new Set(withVisits.flatMap(trip => trip.visits.filter(v => v.final !== true).map(v => v.stopId)));
  const arrivalOnly = new Set(tripStops.flat().filter(id => !left.has(id)));
  // Main stretch: the stops every regular pattern serves, in the longest regular pattern's order.
  const longestRegular = regular.reduce((x, y) => (y.stops.length > x.stops.length ? y : x));
  let mainStops = mainBy === 'shared' ? longestRegular.stops.filter(stop => regular.every(p => p.stops.includes(stop))) : [];
  const disconnected = mainBy === 'shared' && mainStops.length === 0;
  if (mainStops.length === 0) {
    // Regular patterns that share no stop (a route run as two halves meeting at a hub, TTC 25
    // at Don Mills Station; two routes drawn as one group): the regular pattern with the most stop
    // visits (trips times stops) is the main stretch, and the others' own runs are its tails. Not
    // the one with the most trips: TTC 300's 2-stop Pearson T1-T3 hop would be main and the
    // 117-stop trunk a tail.
    const visits = (p: (typeof regular)[number]) => p.trips.length * p.stops.length;
    mainStops = [...regular.reduce((x, y) => (visits(y) > visits(x) ? y : x)).stops];
  }
  const common = new Set(mainStops);

  const timesAt = (stop: string, stretchStops?: readonly string[], endingOnly = false, onlyTrips?: ReadonlySet<string>) => {
    const times = new Set<number>();
    const overnight: number[] = [];
    let count = 0;
    // #1425: at a stretch's reading stop, a trip that ends there and touches the stretch nowhere else
    // only arrives at the stretch; where other trips leave from that stop, its arrival is not a departure
    // of the direction. Niagara 45B ends at NOTL Campus (4361, and goes on as route 40) while 45A starts
    // there: the one-stop stretch read every 8 against 45A's every 20 plus an hourly through trip.
    // Kept: a trip that runs along the stretch and ends at its reading stop (TTC 119A at 10470), and a
    // stop where every trip ends (Niagara 438, GRT 55): there the arrivals are the stretch's only reading.
    const inStretch = stretchStops ? new Set(stretchStops) : null;
    const arrivesOnly = (trip: DirectionTrip, visit: TripVisit) => inStretch != null && visit.final === true
      && !trip.visits.some(v => v.stopId !== stop && inStretch.has(v.stopId));
    const departsHere = inStretch != null && measureTrips.some(trip => {
      const visit = trip.visits.find(v => v.stopId === stop);
      return visit != null && visit.counted !== false && visit.final !== true;
    });
    const countedTrips = new Set<string>();
    const departingTrips = new Set<string>();
    for (const trip of measureTrips) {
      const visit = trip.visits.find(v => v.stopId === stop);
      if (!visit || visit.counted === false || (departsHere && arrivesOnly(trip, visit))) continue;
      // CIV-6520: only these trips (the trips of the tails one row reads together).
      if (onlyTrips && !onlyTrips.has(trip.tripId)) continue;
      // CIV-4198 (endSectionRows trips 'ending'): only the trips that end at this stop.
      if (endingOnly && visit.final !== true) continue;
      count++;
      countedTrips.add(trip.tripId);
      if (visit.final !== true) departingTrips.add(trip.tripId);
      times.add(visit.minutes);
      if (visit.overnightOnly) overnight.push(visit.minutes + MINUTES_PER_DAY);
    }
    const sorted = [...times].sort((a, b) => a - b);
    return { times: sorted, nightTimes: nightServiceDepartureTimes(sorted, overnight), tripCount: count, countedTrips, departingTrips };
  };
  const stretch = (kind: Stretch['kind'], stops: readonly string[], lengthKm: number, keepRef?: string): Stretch => {
    const refStop = kind === 'main' && mainRefStop != null && stops.includes(mainRefStop) ? mainRefStop
      : keepRef != null && stops.includes(keepRef) ? keepRef : middleStop(stops, tripStops, kind === 'main' ? tripEnds : arrivalOnly);
    const all: Stretch = { kind, stops, refStop, lengthKm, ...timesAt(refStop) };
    const departing: Stretch = { kind, stops, refStop, lengthKm, ...timesAt(refStop, stops) };
    if (departing.tripCount === all.tripCount) return all;
    // #1425 guard: leaving the arrivals out may make a period read more often where the arrivals had
    // broken up real service (Niagara 45's AM read 71 against 45A every 20 plus the through trip). But
    // a period left with HEADLINE_MIN_DEPARTURES departures or fewer is too sparse to trust a faster
    // reading or a newly steady one: the settled steadiness test calls three departures steady around
    // the mean of their two gaps, and a steady main stretch lets a tail hand over and be read at its own
    // spacing (#1072). GO 33's PM at 00296 keeps 15:40, 18:18, 18:58 and its old reading (158).
    const before = stretchPeriods(all), after = stretchPeriods(departing);
    const sparseFaster = PERIOD_WINDOWS.some(({ key, start, end }) => {
      if (forCrossMidnightWindow([...departing.times], end).filter(t => t >= start && t < end).length > HEADLINE_MIN_DEPARTURES) return false;
      const b = before[key], a = after[key];
      const faster = a.value != null && (b.value == null || a.value < b.value);
      const newlySteady = (a.sustained === true && b.sustained !== true) || (a.sustainedMid === true && b.sustainedMid !== true) || (a.counts && !b.counts);
      return faster || newlySteady;
    });
    return sparseFaster ? all : departing;
  };

  let main = mainStops.length > 0 ? stretch('main', mainStops, runKm(mainStops, stopCoord) ?? 0) : null;

  // Tails: each regular pattern's runs off the main stretch, split wherever the set of regular
  // patterns serving the stops changes, that pass the shared-stretch test. Two branches that share
  // a road beyond the main stretch and then part (TTC 102B and 102D on Markham Rd, 102D alone to
  // Major Mackenzie) give a shared tail and a 102D-only tail, so the slower part is not read at a
  // stop both serve. The same segment from several patterns is one tail.
  const min = pieceMinimum();
  const servingSet = (stop: string) => regular.filter(p => p.stops.includes(stop)).map(p => regular.indexOf(p)).join(',');
  const segments = new Map<string, { stops: string[]; km: number; whole: boolean; position: 'after' | 'before' | 'between' }>();
  for (const pattern of regular) {
    let run: string[] = [];
    let runSet: string | null = null;
    let runStart = 0;
    const close = () => {
      // A disconnected piece is not a branch off the main stretch, so it is a stretch of its
      // own whatever its length (NYC subway S's 4-stop Franklin Av shuttle).
      const wholePiece = disconnected && run.length === pattern.stops.length;
      if (wholePiece || run.length >= min.minStops) {
        const length = runKm(run, stopCoord);
        const key = [...run].sort().join('>');
        if (length != null && (wholePiece || length >= min.minKm) && !segments.has(key)) {
          const runEnd = runStart + run.length;
          const mainBefore = pattern.stops.slice(0, runStart).some(stop => common.has(stop));
          const mainAfter = pattern.stops.slice(runEnd).some(stop => common.has(stop));
          segments.set(key, { stops: run, km: length, whole: wholePiece, position: mainBefore && !mainAfter ? 'after' : !mainBefore && mainAfter ? 'before' : 'between' });
        }
      }
      run = [];
      runSet = null;
    };
    for (const [stopIndex, stop] of pattern.stops.entries()) {
      if (common.has(stop)) { close(); continue; }
      const set = servingSet(stop);
      if (runSet !== null && set !== runSet) close();
      if (run.length === 0) runStart = stopIndex;
      run.push(stop);
      runSet = set;
    }
    close();
  }
  const merged = [...segments.values()];
  // CIV-1959 B4: a tail under the legacy minimum exists only with ATLAS_PIECES_BY_TRIPS, and only a regular one may be a piece
  // (3+ evenly spaced trips that run a whole daytime period, with no half-period floor: a short burst is no boundary). One-off and irregular runs (garage,
  // school, a single trip, uneven bursts) never split a piece.
  const regularInCache = new Map<(typeof regular)[number], Map<string, boolean>>();
  const regularIn = (q: (typeof regular)[number], start: number, end: number): boolean => {
    let byWindow = regularInCache.get(q);
    if (!byWindow) { byWindow = new Map(); regularInCache.set(q, byWindow); }
    const k = `${start}-${end}`;
    let hit = byWindow.get(k);
    if (hit === undefined) { hit = isRegularPieceInPeriod(departuresAt(q.trips, q.stops[Math.floor(q.stops.length / 2)]), start, end); byWindow.set(k, hit); }
    return hit;
  };
  const stretched = main ? merged.flatMap(t => {
    const s = { ...stretch('tail', t.stops, t.km), position: t.position, ...(t.position === 'before' ? { originStarts: regular.some(p => t.stops.includes(p.stops[0])) } : {}) };
    // Off, or a disconnected whole piece, or already legacy-sized: exactly as before.
    if (!piecesByTripsFromEnv() || t.whole || (t.stops.length >= LEGACY_PIECE_MINIMUM.minStops && t.km >= LEGACY_PIECE_MINIMUM.minKm)) return [s];
    // Per period: the patterns regular in it decide. A stop every regular trip of the period serves is no boundary in it (M101: the
    // limited pattern is gone at night, so the stops only the local served by day are part of the one piece then).
    const servers = regular.filter(q => q.stops.includes(t.stops[0]));
    const activeIn = PERIOD_WINDOWS.filter(({ key, start, end }) => DAYTIME_PERIODS.includes(key)
      && isRegularPieceInPeriod(s.times, start, end)
      && servers.some(q => regularIn(q, start, end))
      && regular.some(q => !servers.includes(q) && regularIn(q, start, end))).map(w => w.key);
    return activeIn.length > 0 ? [{ ...s, byTrips: true as const, activeIn }] : [];
  }) : [];
  // Legacy-sized tails first, by-trips ones after, so a tail's index among the headline voters is its index in the list.
  let tails: readonly Stretch[] = [...stretched.filter(t => !t.byTrips), ...stretched.filter(t => t.byTrips)];

  const timesAtStopCache = new Map<string, ReturnType<typeof timesAt>>();
  const timesAtStop = (stop: string, endingOnly = false, onlyTrips?: ReadonlySet<string>) => {
    if (onlyTrips) return timesAt(stop, undefined, endingOnly, onlyTrips);
    if (endingOnly) return timesAt(stop, undefined, true);
    let hit = timesAtStopCache.get(stop);
    if (!hit) { hit = timesAt(stop); timesAtStopCache.set(stop, hit); }
    return hit;
  };
  const throughTimesAlong = (stops: readonly string[]) => {
    const index = new Map(stops.map((stop, i) => [stop, i] as const));
    const times = stops.map(() => new Set<number>());
    const overnight = stops.map(() => [] as number[]);
    const counts = stops.map(() => 0);
    for (const trip of measureTrips) {
      const at = new Map<number, TripVisit>();
      // #1910: how many of the trip's own stops off this line it has made by each visit, so a trip that leaves the line
      // between two of its stops (another branch's road) never counts at the line's stops in between.
      const offLineBefore = new Map<number, number>();
      let offLine = 0;
      for (const visit of trip.visits) {
        const i = index.get(visit.stopId);
        if (i == null) { offLine++; continue; }
        if (visit.counted === false || at.has(i)) continue;
        at.set(i, visit);
        offLineBefore.set(i, offLine);
      }
      if (at.size === 0) continue;
      const served = [...at.keys()].sort((a, b) => a - b);
      for (let s = 0; s < served.length; s++) {
        const from = served[s], to = served[s + 1] ?? served[s];
        const a = at.get(from)!, b = at.get(to)!;
        // The served stop itself, then the stops it skips before its next one, at times interpolated
        // between the two by stop position. #1910: only where the trip stays on this line between the two (an
        // express skipping stops); one that stops elsewhere in between ran another road (Spokane 20's via-Riverside
        // trips never pass Clarke Ave, yet read there and made the branch every 15 instead of 30).
        const leftLine = (offLineBefore.get(to) ?? 0) !== (offLineBefore.get(from) ?? 0);
        const last = to === from || leftLine ? from + 1 : to;
        for (let i = from; i < last; i++) {
          const minutes = i === from ? a.minutes : Math.round(a.minutes + ((b.minutes - a.minutes) * (i - from)) / (to - from));
          counts[i]++;
          times[i].add(minutes);
          if (a.overnightOnly) overnight[i].push(minutes + MINUTES_PER_DAY);
        }
      }
    }
    return stops.map((_, i) => {
      const sorted = [...times[i]].sort((a, b) => a - b);
      return { times: sorted, nightTimes: nightServiceDepartureTimes(sorted, overnight[i]), tripCount: counts[i] };
    });
  };
  // CIV-4405 (Ryan's pick 1; wording awaiting his OK): an end part of the main stretch that runs clearly less often than its
  // busier part is split off as a tail of its own (`thin`), so it gets its own figure and map colour, as a branch does.
  // NYCT B16 toward Fort Hamilton, weekday AM: the route read every 5 while its Dahill Rd end ran every 12 and Shore Rd end every 9.
  // A stop is thin in a period when its through-read is at least THIN_PART.ratio times the best (lowest) stop of the main
  // stretch in that period; it must be thin in every period where it has a read, so the section is the same in every period. A run of
  // thin stops at an end is split off when it is THIN_PART.minStops long and THIN_PART.minKm, and only when the busier part
  // left is that long too. Thin runs in the middle of the stretch stay as they are (counted in thinMiddleRuns).
  let thinMiddleRuns = 0;
  if (main && main.stops.length > 0) {
    const stops = main.stops;
    const found = thinEnds(stops, stopPeriodReads(stops, throughTimesAlong, THIN_PERIODS, undefined, undefined, true), run => runKm(run, stopCoord));
    thinMiddleRuns = found.middleRuns;
    // An end part that every trip of the busier part also serves does not run less often, whatever its spacing reads:
    // it is split off only when fewer trips pass it than pass the whole busier part (Summit Stage X Flyer read thin beside
    // stops where its 12 trips come in pairs, and its figure went from 19 to 59). The busier part counts its fewest trips at
    // a stop, the ones that run all of it: extra trips over a few of its stops (X Flyer's 20 at six stops) don't make the
    // end thinner.
    const tripCounts = throughTimesAlong(stops).map(s => s.tripCount);
    const most = (from: number, to: number) => Math.max(0, ...tripCounts.slice(from, to));
    const busierRun = tripCounts.slice(found.head, stops.length - found.foot);
    const busier = busierRun.length ? Math.min(...busierRun) : 0;
    const head = found.head > 0 && most(0, found.head) < busier ? found.head : 0;
    const foot = found.foot > 0 && most(stops.length - found.foot, stops.length) < busier ? found.foot : 0;
    const rest = stops.slice(head, stops.length - foot);
    if (head > 0 || foot > 0) {
      const part = (run: readonly string[], position: 'before' | 'after'): Stretch =>
        ({ ...stretch('tail', run, runKm(run, stopCoord) ?? 0), position, thin: true });
      const thinTails = [
        ...(head > 0 ? [part(stops.slice(0, head), 'before')] : []),
        ...(foot > 0 ? [part(stops.slice(stops.length - foot), 'after')] : []),
      ];
      // The route's figure stays the busier part's (Ryan, 2026-12-07): it is still read at the main stretch's old reference
      // stop when that stop is in the busier part. A new middle stop of the shorter stretch moved the first and last trips
      // read and dropped a trip from the period (LA Metro 720 Saturday late 76 to 85, Laketran 10 PM 100 to 110, dry run 5).
      main = stretch('main', rest, runKm(rest, stopCoord) ?? 0, main.refStop);
      // After the legacy-sized tails, before the by-trips ones (a tail's index among the headline voters is its index in the list).
      tails = [...tails.filter(t => !t.byTrips), ...thinTails, ...tails.filter(t => t.byTrips)];
    }
  }
  const regularIds = new Set(regular.map(p => p.stops.join('>')));
  const tailHandoverTimes = (tailIndex: number) => {
    const tail = tails[tailIndex];
    const on = new Set<number>();
    const off = new Set<number>();
    if (!main || !tail) return { on: [], off: [] };
    const tailStops = new Set(tail.stops);
    // Siblings take the same trip between the same two terminals by another road (HSR 16: Meadowlands
    // to Garner at Wilson, via Wilson or via Fiddler's Green), on a regular pattern. A peak extension
    // or an evening cut-back to another terminal (CTA 28 to Union Station, TransLink 9 late to
    // Granville), and a few variant trips (AC Transit 22's late Grand Lake runs), leave the cut
    // stretch without service and are not a handover.
    const onPatterns = regular.filter(p => p.stops.some(stop => tailStops.has(stop)));
    const siblingOf = (stops: readonly string[]) => onPatterns.some(p =>
      sameTerminal(p.stops[0], stops[0]) && sameTerminal(p.stops[p.stops.length - 1], stops[stops.length - 1]));
    for (const trip of measureTrips) {
      const stops = trip.visits.map(v => v.stopId);
      if (!regularIds.has(stops.join('>'))) continue;
      const atRef = trip.visits.find(v => v.stopId === main.refStop);
      if (!atRef || atRef.counted === false) continue;
      if (stops.some(stop => tailStops.has(stop))) on.add(atRef.minutes);
      else if (stops.some(stop => !common.has(stop)) && siblingOf(stops)) off.add(atRef.minutes);
    }
    return { on: [...on].sort((a, b) => a - b), off: [...off].sort((a, b) => a - b) };
  };
  // #1888 (NYC S44 weekday PM peak: "until 4:43 PM" at the middle stop, while nine later trips turn back at Post Av before
  // it). Each trip that never serves the reference stop is compared, at the stop where it comes nearest it, with the trip that sets the time.
  const tripsPastWithoutStop = (edge: { from?: number; until?: number }, start: number, end: number): number => {
    const at = edge.until ?? edge.from;
    if (!main || at == null) return 0;
    const { refStop } = main;
    const index = new Map(main.stops.map((stop, i) => [stop, i] as const));
    const refIndex = index.get(refStop);
    const setter = measureTrips.find(trip => trip.visits.some(v => v.stopId === refStop && v.counted !== false && v.minutes === at));
    if (refIndex == null || !setter) return 0;
    const setterAt = new Map(setter.visits.map(v => [v.stopId, v.minutes] as const));
    return measureTrips.filter(trip => {
      if (trip.visits.some(v => v.stopId === refStop)) return false;
      const on = trip.visits.filter(v => index.has(v.stopId));
      if (on.length < 2) return false;
      const before = on.filter(v => index.get(v.stopId)! < refIndex), after = on.filter(v => index.get(v.stopId)! > refIndex);
      // Short of the stop, or starting past it: compared where the trip comes nearest. On both sides of it, by another path that
      // skips it (Bridgeport 5 weekday evening, El Paso 02): at the nearest stop before it that the setting trip serves too.
      const nearest = after.length === 0 ? before[before.length - 1] : before.length === 0 ? after[0]
        : before.filter(v => setterAt.has(v.stopId)).pop() ?? after.find(v => setterAt.has(v.stopId));
      if (!nearest) return false;
      const then = setterAt.get(nearest.stopId);
      if (then == null) return false;
      return edge.until != null ? nearest.minutes > then && nearest.minutes < end : nearest.minutes < then && nearest.minutes >= start;
    }).length;
  };
  return { key, main, tails, regularPatternCount: regular.length, variantTripCount, disconnected: disconnected || undefined, ...(thinMiddleRuns > 0 ? { thinMiddleRuns } : {}), timesAtStop, throughTimesAlong, tailHandoverTimes, tripsPastWithoutStop };
}
