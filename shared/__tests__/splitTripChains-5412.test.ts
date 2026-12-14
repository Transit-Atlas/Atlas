import { describe, expect, it } from 'vitest';
import { splitTripChains, type SplitTripStop } from '../splitTripChains';

// CIV-5412: the pipeline's split-trip rule (CIV-4682/CIV-5111), shared so Live joins the same pieces the map does.
const trip = (trip_id: string, extra: Partial<{ block_id: string; route_id: string; direction_id: string; service_id: string }> = {}) =>
  ({ trip_id, route_id: '47', service_id: 'wk', block_id: 'b1', direction_id: '0', ...extra });
const stops = (...xs: [string, number][]): SplitTripStop[] => xs.map(([stopId, t]) => ({ stopId, arr: t, dep: t }));

describe('splitTripChains (CIV-5412)', () => {
  const times: Record<string, SplitTripStop[]> = {
    a: stops(['caledonia', 0], ['x', 300], ['lansdowne', 600]),
    b: stops(['lansdowne', 720], ['y', 900], ['queen', 1200]),
    c: stops(['queen', 4000], ['y', 4300], ['lansdowne', 4600]), // the way back: other direction below
    late: stops(['lansdowne', 1000], ['y', 1100], ['queen', 1300]),
  };
  const of = (id: string) => times[id];
  it('joins the next trip in the block that starts at the stop the run ended at, within 5 minutes', () => {
    expect([...splitTripChains([trip('a'), trip('b')], of)]).toEqual([['a', ['a', 'b']]]);
  });
  it('keeps trips apart across blocks, directions, routes, a gap over 5 minutes, or frequency trips', () => {
    expect(splitTripChains([trip('a'), trip('b', { block_id: 'b2' })], of).size).toBe(0);
    expect(splitTripChains([trip('a'), trip('b', { direction_id: '1' })], of).size).toBe(0);
    expect(splitTripChains([trip('a'), trip('b', { route_id: '48' })], of).size).toBe(0);
    expect(splitTripChains([trip('a'), trip('late')], of).size).toBe(0);
    expect(splitTripChains([trip('a'), trip('b')], of, new Set(['b'])).size).toBe(0);
  });
  it("keeps a loop's laps apart (the next lap shares more than the joining stop)", () => {
    const loop: Record<string, SplitTripStop[]> = { l1: stops(['t', 0], ['m', 300], ['n', 600]), l2: stops(['n', 660], ['m', 900], ['t', 1200]) };
    expect(splitTripChains([trip('l1'), trip('l2')], id => loop[id]).size).toBe(0);
  });
});
