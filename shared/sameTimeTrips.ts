/**
 * CIV-6327's rule, first needed by CIV-7530: trips alike in every stop and time count once (Strategy, 2026-12-25 and 2026-12-27). A file can list one bus
 * twice (CDTA 805's 7:51 AM Blue Line trip), and can't say whether the second is an extra bus.
 */
import type { Timetable } from './timetable';

/**
 * Trips at exactly the same stops, times and boarding as an earlier trip of their route and direction, as [trip, day mask] pairs: the days on which both run.
 * With `vehicleOf`, only those the earlier trip's own vehicle would run twice: one bus can't, so they are certainly repeats (Timetable.repeats).
 */
export function sameTimeTrips(t: Pick<Timetable, 'trips' | 'tripDirections' | 'noPickup'>, vehicleOf?: (trip: number) => string): number[] {
  const shut = new Map<number, number[]>(), out: number[] = [];
  for (let k = 0; k < (t.noPickup?.length ?? 0); k += 2) { const own = shut.get(t.noPickup![k]); if (own) own.push(t.noPickup![k + 1]); else shut.set(t.noPickup![k], [t.noPickup![k + 1]]); }
  // By route, direction, first time and length first: whole trips are compared only where those agree.
  const near = new Map<string, number[]>();
  t.trips.forEach(([route, , , v], i) => { const key = `${route}|${t.tripDirections?.[i] ?? ''}|${v[1]}|${v.length}|${v[v.length - 2]}`; const own = near.get(key); if (own) own.push(i); else near.set(key, [i]); });
  for (const own of near.values()) {
    if (own.length < 2) continue;
    const days = new Map<string, number>();
    for (const i of own) {
      const [, , mask, v] = t.trips[i], key = `${v.join()}|${[...(shut.get(i) ?? [])].sort((a, b) => a - b).join()}${vehicleOf ? `|${vehicleOf(i)}` : ''}`, before = days.get(key) ?? 0;
      if (before & mask) out.push(i, before & mask);
      days.set(key, before | mask);
    }
  }
  return out;
}
