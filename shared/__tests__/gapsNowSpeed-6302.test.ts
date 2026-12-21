import { describe, expect, it } from 'vitest';
import { recentFromSnapshots } from '../liveSnapshots';
import { routeSnapshots, snapshotsByRoute } from '../liveGapsNow';
import type { NowSnapshot } from '../liveNow';

// CIV-6302: Live's "min apart now" for the TTC (199 routes) took about 15 s. Each route filtered every car of every
// snapshot again; the cars are now listed by route once per answer. The figures must not move.

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const ROUTES = ['501', '504', '505', '', '29', '929'];
const snapshots: NowSnapshot[] = Array.from({ length: 20 }, (_, k) => ({
  capturedAt: 1_800_000_000 + k * 30,
  vehicles: Array.from({ length: 60 }, (_, i) => ({ id: `v${i}`, r: ROUTES[Math.floor(rand() * ROUTES.length)], tripId: rand() < 0.1 ? null : `t${i}`, d: rand() < 0.5 ? 0 : 1, lat: 43.6 + rand() / 10, lon: -79.4 + rand() / 10, t: rand() < 0.1 ? null : 1_800_000_000 + k * 30 - 5 })),
}));

describe('min apart now lists each route\'s cars once per answer, with the same cars (CIV-6302)', () => {
  const indexed = snapshotsByRoute(snapshots);
  for (const ids of [['501'], ['29', '929'], ['929', '29', '505'], ['nope'], ['', '504']]) {
    it(`gives route ids ${JSON.stringify(ids)} the same cars, in the same order, as a filter over every car`, () => {
      const set = new Set(ids);
      const own = routeSnapshots(indexed, set);
      expect(own).toEqual(snapshots.map(s => ({ capturedAt: s.capturedAt, vehicles: s.vehicles.filter(v => set.has(v.r)) })));
      // What the gaps read: the same recent half hour as before.
      expect(recentFromSnapshots(own, id => !!id)).toEqual(recentFromSnapshots(snapshots, id => !!id && set.has(id)));
    });
  }
});
