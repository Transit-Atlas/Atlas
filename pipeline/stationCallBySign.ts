import type { GtfsStopTime } from '../types/gtfs.js';
import { boardsAt } from './stopEligibility.js';
import { t2m } from './transit-utils.js';

/**
 * CIV-7670: a train that runs in, round a loop and back out calls at the same station twice, on two platforms and under two signs, and the
 * station counts one call. It counts the one under the sign the train ends with, which is the sign on the card's line: Chicago's Pink Line to
 * 54th/Cermak leaves California every 13 minutes late in the evening, and the first call, signed for the Loop, read every 15.
 * Returns, for each such station, the stop_sequence of the call to count. A station with no timed boarding under that last sign before the end
 * of the trip isn't there, and keeps its first call.
 */
export function stationCallsBySign(rows: readonly GtfsStopTime[], parentOf: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  const signOf = (row: GtfsStopTime) => (row.stop_headsign ?? '').trim();
  let last = '';
  for (const row of rows) last = signOf(row) || last;
  if (!last) return out;
  const first = new Map<string, GtfsStopTime>();
  rows.forEach((row, i) => {
    const station = parentOf.get(row.stop_id);
    if (!station) return;
    const before = first.get(station);
    if (!before) { first.set(station, row); return; }
    if (out.has(station) || before.stop_id === row.stop_id || i === rows.length - 1) return;
    if (signOf(before) && signOf(before) !== last && signOf(row) === last && boardsAt(row) && t2m(row.departure_time || row.arrival_time || '') !== null) out.set(station, String(row.stop_sequence));
  });
  return out;
}
