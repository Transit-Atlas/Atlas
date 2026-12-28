import { signDirectionPair, type SignedRow } from '../shared/signDirection.js';
import { DAY_BIT, type Timetable } from '../shared/timetable.js';

/**
 * An agency with `directionsFromSigns` on: each route row keeps the way its direction is signed that day, where the day's signs pass
 * signDirectionPair. The timetable keeps every sign as the agency wrote it; the rows' own destinations have lost the letter.
 */
export function stampSignDirections(features: ReadonlyArray<{ properties?: Record<string, unknown> | null }>, t: Pick<Timetable, 'routes' | 'headsigns' | 'trips' | 'tripDirections'>): number {
  const signs = new Map<string, Record<0 | 1, Set<string>>>();
  t.trips.forEach(([route, sign, mask], i) => {
    const way = t.tripDirections?.[i];
    if (way !== 0 && way !== 1) return;
    for (const [day, bit] of Object.entries(DAY_BIT)) {
      if (!(mask & bit)) continue;
      const key = `${t.routes[route][0]}\t${day}`;
      (signs.get(key) ?? signs.set(key, { 0: new Set(), 1: new Set() }).get(key)!)[way].add(t.headsigns[sign] ?? '');
    }
  });
  let stamped = 0;
  for (const { properties } of features) {
    const p = properties as SignedRow | null | undefined;
    const own = p?.routeId != null && p.stopId == null ? signs.get(`${p.routeId}\t${p.day}`) : undefined;
    const pair = own && signDirectionPair({ 0: [...own[0]], 1: [...own[1]] }, p!.routeShortName ?? '');
    if (!pair) continue;
    p!.signDirection = pair[Number(p!.directionId ?? 0) === 1 ? 1 : 0];
    stamped++;
  }
  return stamped;
}
