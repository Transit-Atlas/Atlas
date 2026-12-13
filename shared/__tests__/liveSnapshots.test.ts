import { describe, expect, it } from 'vitest';
import * as core from '../liveCore';
import * as snaps from '../liveSnapshots';

// CIV-4274: the snapshot and trip-direction helpers moved out of liveCore.ts unchanged; the core still hands out the same ones.
describe('liveSnapshots (CIV-4274)', () => {
  it('liveCore re-exports the very same helpers, so every caller gets identical output', () => {
    for (const name of ['RECENT_WINDOW_SEC', 'positionsSnapshot', 'addSnapshot', 'analysisTripDirections', 'mapDirectionPairing', 'liveTripDirections', 'recentFromSnapshots'] as const) {
      expect(core[name], name).toBe(snaps[name]);
    }
  });

  it('builds, dedupes and windows snapshots as before', () => {
    const a = snaps.positionsSnapshot([{ id: 'v1', tripId: 't1', lat: 43.6, lon: -79.4, tsEpoch: null }, { id: 'v2', tripId: 't2', lat: 43.7, lon: -79.3, tsEpoch: 990 }], 1000);
    expect(a).toEqual({ capturedAt: 1000, v: [['v1', 't1', 43.6, -79.4, 1000], ['v2', 't2', 43.7, -79.3, 990]] });
    const buf = snaps.addSnapshot([], a);
    expect(snaps.addSnapshot(buf, { ...a, capturedAt: 1010 })).toBe(buf);
    const later = { capturedAt: 1000 + snaps.RECENT_WINDOW_SEC + 1, v: [['v1', 't1', 43.61, -79.4, 2900] as [string, string, number, number, number]] };
    expect(snaps.addSnapshot(buf, later)).toEqual([later]);
  });

  it('pairs map and analysis directions and places unlisted trips as before', () => {
    const tripDirections = { 0: ['a', 'b'], 1: ['c'] };
    expect([...snaps.analysisTripDirections(tripDirections)]).toEqual([['a', 0], ['b', 0], ['c', 1]]);
    const vehicles = [{ tripId: 'a', directionId: 1 }, { tripId: 'b', directionId: 1 }, { tripId: 'c', directionId: 0 }, { tripId: 'x', directionId: 1 }, { tripId: 'y', directionId: null }];
    expect([...snaps.mapDirectionPairing(vehicles, snaps.analysisTripDirections(tripDirections))]).toEqual([[1, 0], [0, 1]]);
    expect([...snaps.liveTripDirections(vehicles, tripDirections)].map(([d, s]) => [d, [...s]])).toEqual([[0, ['x']]]);
  });

  it('reads recorder snapshots for one route as before', () => {
    const out = snaps.recentFromSnapshots([{ capturedAt: 50, vehicles: [{ id: 'v', r: '63', tripId: null, lat: 1, lon: 2, t: null }, { id: 'w', r: '29', lat: 3, lon: 4, t: 40 }] }], r => r === '63');
    expect(out).toEqual([{ capturedAt: 50, v: [['v', '', 1, 2, 50]] }]);
  });
});
