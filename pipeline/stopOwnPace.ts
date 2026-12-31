/**
 * CIV-7588, CIV-7605: where a card line that names a change of pace ("every 17 min until 4:58 PM, then every 33 min"; "every 36 min, then every 10
 * from 6:03 PM") is not what a stop's own buses do.
 * The words are read at one stop, over every bus there; a stop card prints them at each stop, on each destination's line. SEPTA 113
 * weekday PM peak at 31874 toward Claymont: buses every half hour from 3:04 PM, because the 17 counted the Chester buses too. Each line
 * is checked against its own buses at the stop: a destination's line against that destination's, the Shared stretch line against
 * every bus of the direction. Written on the stop-edges entry only where a line fails; the stop card then leaves the change of pace out.
 */
import { PERIOD_KEYS, PERIOD_MINUTES, type PeriodKey } from '../shared/rules/periods.js';
import { earlyBusesNamed } from '../shared/periodEdgeWords.js';
import { nameFirstBuses } from '../shared/firstBusEdge.js';
import type { ShapeProperties } from '../shared/cardTypes.js';
import type { PeriodEdge } from '../shared/periodEdge.js';
import { directionStretch } from '../shared/measuringStop.js';
import { pieceAtStop, type PieceReadings, type PieceTreatment } from '../shared/pieceReadings.js';
import { totalDepartures } from '../shared/combinedService.js';
import { samePace, waitFitsEvery, type PaceChange, type SharedTrips, type StopEdgesByPeriod, type StopOffPace, type StopPeriodEdge } from '../shared/stopEdges.js';
import { GRACE_MINUTES } from '../shared/rules/frequency.js';
import { MIN_OWN_DEPARTURES } from '../shared/ownDepartures.js';
import { clockMinute, departuresInWindow, forCrossMidnightWindow, medianHeadwayInWindow } from './headway/windows.js';
import type { TripVisit } from './tripSets.js';

/** The words can carry another stop's minute, so a bus this close after `until`, or before `from`, still belongs to that part. */
const PACE_SLACK_MINUTES = 3;

type Slowdown = PeriodEdge & { until: number; then: number };
const isSlowdown = (e: Partial<PeriodEdge> | null | undefined): e is Slowdown => e?.until != null && e.then != null && e.every != null;
type SlowStart = PeriodEdge & { from: number; before: number };
const isSlowStart = (e: Partial<PeriodEdge> | null | undefined): e is SlowStart => e?.from != null && e.before != null && e.every != null;
const changesPace = (e: Partial<PeriodEdge> | null | undefined): e is Slowdown | SlowStart => isSlowdown(e) || isSlowStart(e);

/** The change of pace alone: its named long wait and its worked-out times aside. */
const paceOf = ({ every, until, then, from, before, early }: Slowdown | SlowStart): PaceChange =>
  (until != null && then != null ? { until, every, then } : { from, every, before, ...(early ? { early } : {}) });

const waits = (t: readonly number[]) => t.slice(1).map((x, i) => x - t[i]);
/**
 * The longest wait at a stop in a period, from its start to its end: a number alone promises buses for all of it (Strategy, CIV-7605).
 * NJ Transit 199 at 26063, weekday PM peak: buses every 12 to 14 minutes, but the first is at 4:58, so no "every 12".
 */
const longestWait = (buses: readonly number[], start: number, end: number) => Math.max(...waits([start, ...buses, end]));

/**
 * Whether a stop's buses in the period do what the slowdown says (Strategy, CIV-7588): up to `until`, 3 buses or more, or 2 when their
 * wait is within a minute of the number (CIV-4873), with no wait longer than `every`; after it, buses with no wait longer than `then`,
 * but for the one long wait the words name. Buses that stop before the period ends are not judged here (CIV-6735).
 */
export function slowdownHoldsAt(buses: readonly number[], edge: Slowdown): boolean {
  const first = buses.filter(t => t <= edge.until + PACE_SLACK_MINUTES);
  const later = buses.slice(first.length);
  if (first.length < 2 || later.length === 0) return false;
  if (first.length === 2 && Math.abs(first[1] - first[0] - edge.every) > 1) return false;
  if (waits(first).some(w => !waitFitsEvery(w, edge.every)) || edge.until - first[first.length - 1] > edge.every + GRACE_MINUTES) return false;
  const long = waits([first[first.length - 1], ...later]).filter(w => !waitFitsEvery(w, edge.then));
  return long.length === 0 || (long.length === 1 && edge.thenGap != null && waitFitsEvery(long[0], edge.thenGap));
}

/**
 * CIV-7605: slowdownHoldsAt turned round (Strategy, 2026-12-26). From `from` on, 3 buses or more, or 2 when their wait is within a minute
 * of the number, with no wait longer than `every`; before it, a bus or more, with no wait longer than `before` up to the first of the faster ones.
 * NJ Transit 107 at 2149, weekday 3–7 PM: "every 28 min, then every 22 from 4:18 PM", with buses at 3:15 and 3:50. A first bus that comes late
 * is judged apart (promisesEarlierBuses).
 */
export function slowStartHoldsAt(buses: readonly number[], edge: SlowStart): boolean {
  const faster = buses.filter(t => t >= edge.from - PACE_SLACK_MINUTES);
  const slower = buses.slice(0, buses.length - faster.length);
  if (faster.length < 2 || slower.length === 0) return false;
  if (faster.length === 2 && Math.abs(faster[1] - faster[0] - edge.every) > 1) return false;
  if (waits(faster).some(w => !waitFitsEvery(w, edge.every)) || faster[0] - edge.from > edge.every + GRACE_MINUTES) return false;
  return waits([...slower, faster[0]]).every(w => waitFitsEvery(w, edge.before));
}

const holdsAt = (buses: readonly number[], edge: Slowdown | SlowStart): boolean => (isSlowdown(edge) ? slowdownHoldsAt(buses, edge) : slowStartHoldsAt(buses, edge));

/**
 * CIV-7605 (Strategy, 2026-12-26): "every 64 min, then every 21 from 5:52 PM" where the first bus here leaves at 5:43 PM promises buses from 3 PM.
 * Words that name their early buses ("At 9:05 AM, then every 15 from 9:40") promise none before them.
 */
const promisesEarlierBuses = (buses: readonly number[], edge: Slowdown | SlowStart, start: number): boolean =>
  isSlowStart(edge) && buses.length > 0 && earlyBusesNamed(edge) == null && !waitFitsEvery(buses[0] - start, edge.before);

/** Whether a reading in place of a slow start says when the buses here start, or needn't: the first one comes within its number. */
const startsAsRead = (buses: readonly number[], t: Exclude<PieceTreatment, { t: 'limited' }>, start: number): boolean =>
  (t.t === 'tail' && t.from != null ? Math.abs(buses[0] - t.from) <= PACE_SLACK_MINUTES : waitFitsEvery(buses[0] - start, t.t === 'tail' ? t.every : t.v));

/**
 * CIV-7605 (Strategy, 2026-12-26): a stop's buses that start too late in the period for their number alone: the first comes later than their
 * usual wait, with its grace. Returns the start and the longest wait after it, rounded up (CIV-4372), where every wait fits the usual one, else
 * `edge` null. Null where they don't start late. periodEdge names no start before the period's midpoint where the buses keep one pace.
 */
export function lateStartOf(buses: readonly number[], start: number, end: number): { edge: { from: number; every: number } | null } | null {
  const usual = medianHeadwayInWindow([...buses], start, end, 2, true);
  if (usual == null || waitFitsEvery(buses[0] - start, usual)) return null;
  const longest = Math.max(...waits(buses));
  return { edge: buses.length >= MIN_OWN_DEPARTURES && waitFitsEvery(longest, usual) ? { from: buses[0], every: Math.ceil(longest) } : null };
}

/** Whether a piece's reading with the change of pace left out is one this line's own buses at the stop run: 3 or more, every wait within the number, to the end it gives. */
function runsReading(buses: readonly number[], t: PieceTreatment | null, periodEnd: number): t is Exclude<PieceTreatment, { t: 'limited' }> {
  if (!t || t.t === 'limited' || buses.length < MIN_OWN_DEPARTURES) return false;
  const every = t.t === 'tail' ? t.every : t.v;
  if (every == null || (t.t === 'tail' && (t.then != null || t.before != null))) return false;
  const last = buses[buses.length - 1], until = t.t === 'tail' ? t.until : undefined;
  return waits(buses).every(w => waitFitsEvery(w, every)) && waitFitsEvery((until ?? periodEnd) - last, every);
}

type EdgeMap = Partial<Record<PeriodKey, PeriodEdge>>;
type PaceRow = Parameters<typeof directionStretch<{ edge?: EdgeMap }>>[0] & {
  pieceReadings?: PieceReadings;
  stretchPeriodEdge?: EdgeMap;
  rowPeriodEdge?: EdgeMap;
  rowMeasuringStopEdge?: EdgeMap;
  rowSubstituteEdge?: EdgeMap;
  stopPeriodEdges?: Record<string, StopEdgesByPeriod>;
  stopHeadways?: Record<string, unknown>;
};

type StopDepartures = Map<string, number[]>;

/**
 * One direction and day's departures by stop, for all its buses and for each destination's. A bus that ends its trip at the stop is no
 * departure there: nobody can board it (NJ Transit 113 at 4534 had 4 of 13 end there in the evening). A bus that calls at two platforms of a
 * station leaves it once, from the first: a station's platforms are read together, and one bus is never two (Strategy, 2026-12-27).
 */
export function boardingsByStop(
  trips: ReadonlyMap<string, ReadonlyArray<TripVisit & { seq: number }>> | undefined, headsigns: ReadonlyMap<string, string | null> | undefined,
  stationOf: (stopId: string) => string = id => id,
): { all: StopDepartures; own: Map<string, StopDepartures> } {
  const all: StopDepartures = new Map(), own = new Map<string, StopDepartures>();
  const add = (to: StopDepartures, v: TripVisit) => { (to.get(v.stopId) ?? to.set(v.stopId, []).get(v.stopId)!).push(v.minutes); };
  for (const [tripId, visits] of trips ?? []) {
    const headsign = headsigns?.get(tripId), seen = new Set<string>(), left = new Set<string>();
    for (const v of [...visits].sort((a, b) => a.seq - b.seq)) {
      if (seen.has(v.stopId)) continue;
      seen.add(v.stopId);
      if (v.counted === false || v.final === true || left.has(stationOf(v.stopId))) continue;
      left.add(stationOf(v.stopId));
      add(all, v);
      if (headsign) add(own.get(headsign) ?? own.set(headsign, new Map()).get(headsign)!, v);
    }
  }
  return { all, own };
}

/** The departures one line counts at a stop, its station's other platforms included, as the stop card reads a station. */
function stationBuses(byStop: ReadonlyMap<string, readonly number[]> | undefined, platforms: readonly string[]): number[] {
  return [...new Set(platforms.flatMap(id => byStop?.get(id) ?? []))].sort((a, b) => a - b);
}

/** Every destination's departures by stop in a direction, and the signs its card lines carry (rows split by where they start share one count). */
export interface DirectionSigns { own: ReadonlyMap<string, ReadonlyMap<string, readonly number[]>>; linesOf: (sign: string) => readonly string[] }

/** Every bus of the direction leaving a stop in a period, two in one minute as two, and the signs it goes under ('' for a trip with none). */
function directionTrips(all: ReadonlyMap<string, readonly number[]> | undefined, { own, linesOf }: DirectionSigns, platforms: readonly string[], start: number, end: number): SharedTrips | null {
  const leaving = (byStop: ReadonlyMap<string, readonly number[]> | undefined) =>
    forCrossMidnightWindow(platforms.flatMap(id => byStop?.get(id) ?? []), end).filter(t => clockMinute(t) >= start && clockMinute(t) < end);
  const buses = leaving(all);
  if (buses.length === 0) return null;
  const bySign = [...own].map(([sign, byStop]) => ({ sign, trips: leaving(byStop).length })).filter(s => s.trips > 0);
  const signed = totalDepartures(bySign.map(s => s.trips));
  return { at: [Math.min(...buses), Math.max(...buses), buses.length], signs: [...bySign.flatMap(s => linesOf(s.sign)), ...(signed < buses.length ? [''] : [])].sort() };
}

/**
 * A copy of a row with its changes of pace as the card words them, the day's first bus named ("At 10:13 AM, then every 15 min from 10:43 AM").
 * Unnamed, the slow start would promise buses from the period's start, and a true line would go (MTA Maryland Light RailLink at 7641, Sunday midday).
 */
export function wordedRow<P extends object>(row: P): P {
  const out = { ...row };
  nameFirstBuses(out as unknown as ShapeProperties);
  return out;
}

/**
 * Marks one row's stops (stopPeriodEdges' offPace and sharedOffPace, in place). `direction` holds the pieces of every row of its
 * direction and day, `own` and `all` the departures by stop of its destination and of its whole direction, `platformsOf` a stop's
 * station. `withoutPace` gives what a piece reads in a period with its change of pace left out, `signs` the direction's destinations.
 */
export function stampOffPace(
  row: PaceRow,
  direction: ReadonlyArray<PieceReadings | undefined>,
  own: ReadonlyMap<string, readonly number[]> | undefined,
  all: ReadonlyMap<string, readonly number[]> | undefined,
  platformsOf: (stopId: string) => readonly string[],
  withoutPace: (refStop: string, period: PeriodKey, value: number) => PieceTreatment | null,
  signs: DirectionSigns = { own: new Map(), linesOf: sign => [sign] },
): void {
  const main = directionStretch<{ edge?: EdgeMap }>(row)?.edge;
  const rowEdges = [row.stretchPeriodEdge, row.rowPeriodEdge, row.rowMeasuringStopEdge, row.rowSubstituteEdge];
  for (const stopId of Object.keys(row.stopHeadways ?? {})) {
    const piece = pieceAtStop(direction, stopId);
    const branch = piece?.kind === 'branch' ? piece : null;
    let ownBuses: number[] | undefined, allBuses: number[] | undefined;
    for (const pk of PERIOD_KEYS) {
      if (pk === 'overnight') continue;
      const { start, end } = PERIOD_MINUTES[pk];
      const inPeriod = (buses: readonly number[]) => departuresInWindow(buses, start, end, false);
      const onPath = branch?.ownPath?.[pk], treatment = onPath === undefined ? branch?.periods[pk] : onPath;
      const pieceEdge = treatment?.t === 'tail' && changesPace(treatment) ? treatment : null;
      const found: StopOffPace[] = [];
      for (const edge of [pieceEdge, ...rowEdges.map(m => m?.[pk]), row.stopPeriodEdges?.[stopId]?.ownEdge?.[pk]]) {
        if (!changesPace(edge) || found.some(f => samePace(f, edge))) continue;
        const buses = inPeriod(ownBuses ??= stationBuses(own, platformsOf(stopId)));
        // A sign no trip of the direction carries can't be judged; a destination with no departure here (its own last stop) fails.
        const promises = promisesEarlierBuses(buses, edge, start);
        if (!own || (holdsAt(buses, edge) && !promises)) continue;
        const without = edge === pieceEdge && branch ? withoutPace(branch.refStop, pk, pieceEdge.v) : null;
        const instead = runsReading(buses, without, end) && (!isSlowStart(edge) || startsAsRead(buses, without, start)) ? without : null;
        // A slow start gone, the number alone would promise buses from the period's start: the line says when its own start, or gives its trips.
        const lateStart = isSlowStart(edge) && !instead ? lateStartOf(buses, start, end) : null, late = promises || lateStart != null;
        const fromFirst: PieceTreatment | null = lateStart?.edge ? { t: 'tail', v: Math.ceil(buses[0] - start), ...lateStart.edge } : null;
        const reads = instead ?? (runsReading(buses, fromFirst, end) ? fromFirst : null);
        found.push({ ...paceOf(edge), ...(reads ? { instead: reads } : {}), ...(late && !instead ? { late: true as const } : {}) });
      }
      if (found.length > 0) {
        const entry = ((row.stopPeriodEdges ??= {})[stopId] ??= {});
        const mine = inPeriod(ownBuses ??= stationBuses(own, platformsOf(stopId)));
        (entry.offPace ??= {})[pk] = found;
        // None is saved too, as [0, 0, 0]: the card drops the line only where the build says so, never where an older file has no count.
        const saved = entry[pk], trips: StopPeriodEdge = mine.length > 0 ? [Math.min(...mine), Math.max(...mine), mine.length] : [0, 0, 0];
        if (!(saved && trips.every((n, i) => n === saved[i]))) (entry.offPaceTrips ??= {})[pk] = trips;
        (entry.offPaceWaits ??= {})[pk] = [
          mine.length > 1 ? longestWait(mine, start, end) : end - start,
          longestWait(inPeriod(allBuses ??= stationBuses(all, platformsOf(stopId))), start, end),
        ];
      }
      const shared = main?.[pk];
      const buses = inPeriod(allBuses ??= stationBuses(all, platformsOf(stopId)));
      const promises = changesPace(shared) && promisesEarlierBuses(buses, shared, start), sharedOff = changesPace(shared) && buses.length > 0 && (promises || !holdsAt(buses, shared));
      if (sharedOff) ((((row.stopPeriodEdges ??= {})[stopId] ??= {}).sharedOffPace ??= {}))[pk] = longestWait(buses, start, end);
      // Either can take the Shared stretch line away (stopRouteLineHeadway), so either keeps the direction's trips for it.
      const trips = sharedOff || found.length > 0 ? directionTrips(all, signs, platformsOf(stopId), start, end) : null;
      if (trips) (((row.stopPeriodEdges ??= {})[stopId] ??= {}).sharedTrips ??= {})[pk] = trips;
    }
  }
}
