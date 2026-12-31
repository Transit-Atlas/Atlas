import type { PeriodKey } from '../shared/rules/periods.js';
import { pairOppositeStop } from '../shared/sharedStops.js';
import { bearing, bearingDiff } from './utils.js';

/** Two stops are on the same side of a stop when the angle between them there is no more than a right angle. */
const SAME_SIDE_DEG = 90;

/** A trip's calls so far at one stop or station: its first counted call and the parts of the day it is counted in. */
export interface CountedCalls { first: number; periods: ReadonlySet<PeriodKey | undefined> }

/**
 * Whether a trip calling again at a stop counts again in a trip count ("3 trips from 5-6 AM"). Never for a figure, colour or
 * filter: those count each trip once (Strategy, 2026-12-23, CIV-6721).
 *
 * A trip calling again counts again only on its way back: it goes on to the stop or station it came from before its first
 * call, or the one opposite. A Brown Line train goes from Kimball to the Loop and back, and leaves Damen each way; a bus that
 * loops round a block and carries on is one trip (Rock Region 23 at 9th@Rock, 33 seconds apart), and so are two platforms in a
 * row (MBTA 8 at Ruggles). That holds within one part of the day: a loop back in the next part counts there too, or its card
 * would say no bus comes (Miami-Dade 23888 at 11470, 6:54 and 7:24 PM).
 * `stopTimes` is one trip's, in stop order; `i` is the later call.
 */
export function secondCallTest(
  stopTimes: ReadonlyArray<{ stop_id: string }>,
  stationOf: ReadonlyMap<string, string>,
  coords: ReadonlyMap<string, { lat: number; lon: number }>,
): (seen: CountedCalls, i: number, period: PeriodKey | undefined) => boolean {
  const placeOf = (id: string) => stationOf.get(id) ?? id;
  const stations = stopTimes.map(st => placeOf(st.stop_id));
  // The nearest call before (-1) or after (1) the one at `i` that is at another station.
  const elsewhere = (i: number, step: 1 | -1): string | undefined => {
    let j = i + step;
    // A call with no stop id is an on-demand zone; two of them are not one place (Four County 83, StarTransit, Virginia Regional).
    while (j >= 0 && j < stations.length && (!stations[j] || stations[j] === stations[i])) j += step;
    return stopTimes[j]?.stop_id;
  };
  const onItsWayBack = (first: number, i: number): boolean => {
    const before = elsewhere(first, -1), after = elsewhere(i, 1);
    if (before === undefined || after === undefined || pairOppositeStop(after, [before], coords, stationOf) === null) return false;
    if (placeOf(after) === placeOf(before)) return true;
    // Only near the one before. A second lap goes on as the first did (exo 20 at 78002), and a trip that carries on goes to the other side of the stop.
    const next = elsewhere(first, 1), here = coords.get(stopTimes[i].stop_id), from = coords.get(before), to = coords.get(after);
    if (!here || !from || !to || (next !== undefined && placeOf(next) === placeOf(after))) return false;
    return bearingDiff(bearing(here.lat, here.lon, from.lat, from.lon), bearing(here.lat, here.lon, to.lat, to.lon)) <= SAME_SIDE_DEG;
  };
  return (seen, i, period) => onItsWayBack(seen.first, i) || !seen.periods.has(period);
}
