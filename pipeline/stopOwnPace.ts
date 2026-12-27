/**
 * CIV-7588: where a card line that names a slowdown ("every 17 min until 4:58 PM, then every 33 min") is not what a stop's own buses do.
 * The words are read at one stop, over every bus there; a stop card prints them at each stop, on each destination's line. SEPTA 113
 * weekday PM peak at 31874 toward Claymont: buses every half hour from 3:04 PM, because the 17 counted the Chester buses too. Each line
 * is checked against its own buses at the stop: a destination's line against that destination's, the Shared stretch line against
 * every bus of the direction. Written on the stop-edges entry only where a line fails; the stop card then leaves the slowdown out.
 */
import { PERIOD_KEYS, PERIOD_MINUTES, type PeriodKey } from '../shared/rules/periods.js';
import type { PeriodEdge } from '../shared/periodEdge.js';
import { directionStretch } from '../shared/measuringStop.js';
import { pieceAtStop, type PieceReadings, type PieceTreatment } from '../shared/pieceReadings.js';
import { sameSlowdown, waitFitsEvery, type StopEdgesByPeriod, type StopOffPace } from '../shared/stopEdges.js';
import { GRACE_MINUTES } from '../shared/rules/frequency.js';
import { MIN_OWN_DEPARTURES } from '../shared/ownDepartures.js';
import { departuresInWindow } from './headway/windows.js';
import type { TripVisit } from './tripSets.js';

/** The words can carry another stop's minute, so a bus this close after `until` still belongs to the first part. */
const UNTIL_SLACK_MINUTES = 3;

type Slowdown = PeriodEdge & { until: number; then: number };
const isSlowdown = (e: Partial<PeriodEdge> | null | undefined): e is Slowdown => e?.until != null && e.then != null && e.every != null;

const waits = (t: readonly number[]) => t.slice(1).map((x, i) => x - t[i]);
/** The longest wait between a stop's buses in a period; with one bus or none, the whole period. */
const longestWait = (buses: readonly number[], start: number, end: number) => (buses.length > 1 ? Math.max(...waits(buses)) : end - start);

/**
 * Whether a stop's buses in the period do what the slowdown says (Strategy, CIV-7588): up to `until`, 3 buses or more, or 2 when their
 * wait is within a minute of the number (CIV-4873), with no wait longer than `every`; after it, buses with no wait longer than `then`,
 * but for the one long wait the words name. Buses that stop before the period ends are not judged here (CIV-6735).
 */
export function slowdownHoldsAt(buses: readonly number[], edge: Slowdown): boolean {
  const first = buses.filter(t => t <= edge.until + UNTIL_SLACK_MINUTES);
  const later = buses.slice(first.length);
  if (first.length < 2 || later.length === 0) return false;
  if (first.length === 2 && Math.abs(first[1] - first[0] - edge.every) > 1) return false;
  if (waits(first).some(w => !waitFitsEvery(w, edge.every)) || edge.until - first[first.length - 1] > edge.every + GRACE_MINUTES) return false;
  const long = waits([first[first.length - 1], ...later]).filter(w => !waitFitsEvery(w, edge.then));
  return long.length === 0 || (long.length === 1 && edge.thenGap != null && waitFitsEvery(long[0], edge.thenGap));
}

/** Whether a piece's reading with the slowdown left out is one this line's own buses at the stop run: 3 or more, every wait within the number, to the end it gives. */
function runsReading(buses: readonly number[], t: PieceTreatment | null, periodEnd: number): t is Exclude<PieceTreatment, { t: 'limited' }> {
  if (!t || t.t === 'limited' || buses.length < MIN_OWN_DEPARTURES) return false;
  const every = t.t === 'tail' ? t.every : t.v;
  if (every == null || (t.t === 'tail' && t.then != null)) return false;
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
 * departure there: nobody can board it (NJ Transit 113 at 4534 had 4 of 13 end there in the evening).
 */
export function boardingsByStop(
  trips: ReadonlyMap<string, ReadonlyArray<TripVisit & { seq: number }>> | undefined, headsigns: ReadonlyMap<string, string | null> | undefined,
): { all: StopDepartures; own: Map<string, StopDepartures> } {
  const all: StopDepartures = new Map(), own = new Map<string, StopDepartures>();
  const add = (to: StopDepartures, v: TripVisit) => { (to.get(v.stopId) ?? to.set(v.stopId, []).get(v.stopId)!).push(v.minutes); };
  for (const [tripId, visits] of trips ?? []) {
    const headsign = headsigns?.get(tripId), seen = new Set<string>();
    for (const v of [...visits].sort((a, b) => a.seq - b.seq)) {
      if (seen.has(v.stopId)) continue;
      seen.add(v.stopId);
      if (v.counted === false || v.final === true) continue;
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

/**
 * Marks one row's stops (stopPeriodEdges' offPace and sharedOffPace, in place). `direction` holds the pieces of every row of its
 * direction and day, `own` and `all` the departures by stop of its destination and of its whole direction, `platformsOf` a stop's
 * station. `withoutPace` gives what a piece reads in a period with its slowdown left out.
 */
export function stampOffPace(
  row: PaceRow,
  direction: ReadonlyArray<PieceReadings | undefined>,
  own: ReadonlyMap<string, readonly number[]> | undefined,
  all: ReadonlyMap<string, readonly number[]> | undefined,
  platformsOf: (stopId: string) => readonly string[],
  withoutPace: (refStop: string, period: PeriodKey, value: number) => PieceTreatment | null,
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
      const pieceEdge = treatment?.t === 'tail' && isSlowdown(treatment) ? treatment : null;
      const found: StopOffPace[] = [];
      for (const edge of [pieceEdge, ...rowEdges.map(m => m?.[pk]), row.stopPeriodEdges?.[stopId]?.ownEdge?.[pk]]) {
        if (!isSlowdown(edge) || found.some(f => sameSlowdown(f, edge))) continue;
        const buses = inPeriod(ownBuses ??= stationBuses(own, platformsOf(stopId)));
        // A sign no trip of the direction carries can't be judged; a destination with no departure here (its own last stop) fails.
        if (!own || slowdownHoldsAt(buses, edge)) continue;
        const instead = edge === pieceEdge && branch ? withoutPace(branch.refStop, pk, pieceEdge.v) : null;
        found.push({ until: edge.until, every: edge.every, then: edge.then, ...(runsReading(buses, instead, end) ? { instead } : {}) });
      }
      if (found.length > 0) {
        const entry = ((row.stopPeriodEdges ??= {})[stopId] ??= {});
        const mine = inPeriod(ownBuses ??= stationBuses(own, platformsOf(stopId)));
        (entry.offPace ??= {})[pk] = found;
        (entry.offPaceWaits ??= {})[pk] = [
          mine.length > 1 ? Math.max(...waits([start, ...mine, end])) : end - start,
          longestWait(inPeriod(allBuses ??= stationBuses(all, platformsOf(stopId))), start, end),
        ];
      }
      const shared = main?.[pk];
      if (!isSlowdown(shared)) continue;
      const buses = inPeriod(allBuses ??= stationBuses(all, platformsOf(stopId)));
      if (buses.length > 0 && !slowdownHoldsAt(buses, shared)) (((row.stopPeriodEdges ??= {})[stopId] ??= {}).sharedOffPace ??= {})[pk] = longestWait(buses, start, end);
    }
  }
}
