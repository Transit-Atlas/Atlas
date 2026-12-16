import { describe, expect, it } from 'vitest';
import { networkCountAnswer, networkCountFrom, networkVehicleCounts } from '../liveNetworkCount';
import { livePaceSec } from '../rules/live';
import type { LiveSnapshotV2 } from '../liveContract';

describe('whole-network vehicle counts (CIV-2939)', () => {
  it('counts vehicles on a trip apart from those with a position but no trip, whatever their route', () => {
    expect(networkVehicleCounts({ entity: [
      { vehicle: { position: {}, trip: { tripId: 't1', routeId: '504' } } },
      { vehicle: { position: {}, trip: { routeId: '29' } } },
      { vehicle: { position: {}, trip: null } },
      { vehicle: { position: {}, trip: { tripId: '', routeId: '' } } },
      { vehicle: { trip: { tripId: 't9' } } },
      {},
    ] })).toMatchObject({ onTrip: 2, noTrip: 2 });
    expect(networkVehicleCounts({})).toEqual({ onTrip: 0, noTrip: 0, atGarage: 0 });
  });
  it('answers from a snapshot that has the counts, and not from one written before them', () => {
    const snap = { agency: 'ttc', capturedAt: 1000, network: { onTrip: 1600, noTrip: 231 } } as LiveSnapshotV2;
    expect(networkCountAnswer(snap, 1030)).toEqual({ agency: 'ttc', at: 1000, vehicles: 1600, noTrip: 231, ageSec: 30 });
    expect(networkCountAnswer({ ...snap, network: undefined }, 1030)).toBeNull();
    expect(networkCountAnswer(null, 1030)).toBeNull();
  });
});

// The freshness bar is two of the agency's own paces, not a fixed two minutes: SF Muni (90 s pace) keeps its count
// when the recorder is one slot behind, though the Live map still shows those buses.
describe('networkCountFrom freshness by pace', () => {
  it('keeps a slow agency\'s count one slot behind, and drops it after two paces', () => {
    const pace = livePaceSec('sfmta');
    expect(networkCountFrom({ vehicles: 216, noTrip: 3, ageSec: 2 * pace - 1 }, pace)).toEqual({ onTrip: 216, noTrip: 3 });
    expect(networkCountFrom({ vehicles: 216, noTrip: 3, ageSec: 2 * pace + 1 }, pace)).toBeNull();
  });
  it('keeps a fast agency\'s count for two minutes, not two 30 s paces (TTC)', () => {
    expect(networkCountFrom({ vehicles: 1600, ageSec: 121 }, livePaceSec('ttc'))).toBeNull();
    expect(networkCountFrom({ vehicles: 1600, ageSec: 119 }, livePaceSec('ttc'))).toEqual({ onTrip: 1600, noTrip: null });
  });
});

// CIV-2990 (#1832): of the vehicles with no trip, those parked at a garage: standing still with at least GARAGE_MIN_VEHICLES
// such vehicles within GARAGE_RADIUS_M. Moving vehicles and a lone parked one stay out.
describe('atGarage (CIV-2990)', () => {
  const at = (lat: number, lon: number, speed = 0) => ({ vehicle: { position: { latitude: lat, longitude: lon, speed } } });
  it('counts a group of parked vehicles, not a lone one or moving ones', async () => {
    const { networkVehicleCounts } = await import('../liveNetworkCount');
    const yard = Array.from({ length: 6 }, (_, i) => at(43.746 + i * 0.0001, -79.532));
    const lone = at(43.70, -79.40);
    const moving = Array.from({ length: 6 }, (_, i) => at(43.80 + i * 0.0001, -79.30, 8));
    const onTrip = { vehicle: { position: { latitude: 43.746, longitude: -79.532, speed: 0 }, trip: { tripId: 't1' } } };
    expect(networkVehicleCounts({ entity: [...yard, lone, ...moving, onTrip] })).toEqual({ onTrip: 1, noTrip: 13, atGarage: 6 });
  });
});

// CIV-4421: Fleet's one row per mode: the recorder counts the on-trip vehicles by mode through the agency's route-to-mode map.
describe('byMode (CIV-4421)', () => {
  it('counts on-trip vehicles by their route\'s mode, skips routes the map lacks, and passes the split to Fleet', async () => {
    const { networkVehicleCounts, networkCountAnswer, networkCountFrom } = await import('../liveNetworkCount');
    const v = (routeId: string | null, tripId = 't') => ({ vehicle: { position: { latitude: 43.7, longitude: -79.4 }, trip: routeId ? { tripId, routeId } : { tripId } } });
    const modes: Record<string, number> = { '501': 0, '504': 0, '7': 3 };
    const counts = networkVehicleCounts({ entity: [v('501'), v('504'), v('7'), v('7'), v('999'), v(null)] }, id => modes[id]);
    expect(counts).toMatchObject({ onTrip: 6, noTrip: 0, byMode: { 0: 2, 3: 2 } });
    expect(networkVehicleCounts({ entity: [v('7')] })).not.toHaveProperty('byMode');
    const snap = { agency: 'ttc', capturedAt: 1000, network: { onTrip: 6, noTrip: 0, byMode: { '0': 2, '3': 2 } } } as unknown as LiveSnapshotV2;
    const body = networkCountAnswer(snap, 1030)!;
    expect(body.byMode).toEqual({ '0': 2, '3': 2 });
    expect(networkCountFrom(JSON.parse(JSON.stringify(body)))!.byMode).toEqual({ 0: 2, 3: 2 });
    expect(networkCountFrom({ vehicles: 5, ageSec: 0 })).not.toHaveProperty('byMode');
  });
});
