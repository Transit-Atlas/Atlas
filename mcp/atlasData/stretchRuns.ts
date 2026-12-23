import type { ShapeProperties } from '../../shared/cardTypes';
import { dirIdNum } from '../../shared/routeBranchGeometry';
import { directionStretch, rowStretch } from '../../shared/measuringStop';
import { decodeStopRuns } from '../../shared/stopRuns';

/** The route's trips at a stop in one direction: each trip's place in its stop order and its departure minute. */
export type StopVisits = ReadonlyMap<number, readonly [position: number, minute: number]>;
export type VisitsAt = (stopId: string, dirId: number) => Promise<StopVisits | null>;
/** Whether a card row's buses run on the shared stretch: along it, the other way, or not on it. Null where the timetable can't say. */
export type StretchRun = 'on' | 'opposite' | 'off' | null;

/** A trip a little before or after the part of the day still belongs to it: a row's own stop can be well past the stretch. */
const TRIP_MARGIN_MIN = 30;

/** A direction's main stretch's stops in travel order, from its row that covers most of it. Its own rows only: a rail line's two ways share their stops. */
export function publishedStretchStops(rows: readonly ShapeProperties[], dirId: number, refStop: string): string[] {
  let best: string[] = [];
  for (const r of rows) {
    if (dirIdNum(r.directionId) !== dirId || directionStretch(r)?.refStop !== refStop || !r.trunkStopMask || !r.stopOrder?.includes(refStop)) continue;
    const onMain = decodeStopRuns(r.trunkStopMask);
    const stops = r.stopOrder.filter((_, i) => onMain[i] === 1);
    if (stops.length > best.length) best = stops;
  }
  return best;
}

/**
 * CIV-6873: whether a stretch is more than one place. Branches that only meet at one stop share no stretch (UTA 830X: one branch ends at
 * Provo Central, where the other starts), nor do ones that meet at two bays of one station. `size` is the release's own stop count.
 */
export function isMoreThanOnePlace(stops: readonly string[], size: number, stationOf: (stopId: string) => string): boolean {
  return size >= 2 && (stops.length < size || new Set(stops.map(stationOf)).size >= 2);
}

/** The ends, the quarter points and the reading stop: enough to tell a trip's way along the stretch. */
function sampleStops(stops: readonly string[], refStop: string): string[] {
  const at = (share: number) => stops[Math.floor((stops.length - 1) * share)];
  return [...new Set([at(0), at(0.25), refStop, at(0.75), at(1)])].sort((a, b) => stops.indexOf(a) - stops.indexOf(b));
}

/**
 * A row's own trips: those that serve the first stop of its list and later the last, so a branch that shares its other stops with the rows beside
 * it isn't read by their buses (TTC 25A and 25C share Don Mills Rd). None there: the trips at its branch's reading stop.
 */
async function rowTrips(row: ShapeProperties, dirId: number, visitsAt: VisitsAt): Promise<StopVisits> {
  const order = row.stopOrder ?? [], none: StopVisits = new Map();
  if (order.length) {
    const [first, last] = [await visitsAt(order[0], dirId) ?? none, await visitsAt(order[order.length - 1], dirId) ?? none];
    const loop = order[0] === order[order.length - 1];
    const both = new Map([...first].filter(([trip, [position]]) => { const end = last.get(trip); return end && (loop || position < end[0]); }));
    if (both.size) return both;
  }
  const ref = row.stretchRole === 'tail' ? rowStretch(row)?.refStop : null;
  return (ref ? await visitsAt(ref, dirId) : null) ?? none;
}

/**
 * CIV-6873, CIV-6872 (#2081, #2080): which of a direction's card rows run on its shared stretch, read from the timetable's trips. A row is
 * on the stretch when at least half its trips in the part of the day pass two of the sampled stops in order. The rows' own stop
 * lists can't say: a branch's list holds only part of its line.
 */
export async function stretchRunsOf(features: readonly ShapeProperties[], stretch: { stops: readonly string[]; /** How many stops the release says it has. */ size: number; refStop: string }, dirId: number, window: { start: number; end: number }, visitsAt: VisitsAt): Promise<StretchRun[]> {
  // Rows that list under half the stretch can't stand for it (Summit Stage's Loop: 7 of 17 stops).
  if (stretch.stops.length < 2 || stretch.stops.length * 2 < stretch.size || !stretch.stops.includes(stretch.refStop)) return features.map(() => null);
  const samples = await Promise.all(sampleStops(stretch.stops, stretch.refStop).map(id => visitsAt(id, dirId)));
  if (samples.some(s => s == null)) return features.map(() => null);
  return Promise.all(features.map(async row => {
    const trips = [...await rowTrips(row, dirId, visitsAt)].filter(([, [, minute]]) => minute >= window.start - TRIP_MARGIN_MIN && minute <= window.end + TRIP_MARGIN_MIN);
    if (!trips.length) return null;
    let along = 0, against = 0;
    for (const [trip] of trips) {
      const positions = samples.flatMap(s => s!.get(trip)?.[0] ?? []);
      if (positions.length < 2) continue;
      // Step by step, not end to end: a loop's trip is back at its first stop at the end.
      const forward = positions.slice(1).filter((p, i) => p > positions[i]).length;
      if (forward * 2 >= positions.length - 1) along++; else against++;
    }
    return along * 2 >= trips.length ? 'on' : against * 2 >= trips.length ? 'opposite' : 'off';
  }));
}
