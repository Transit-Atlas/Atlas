import { describe, expect, it } from 'vitest';
import { makeRidesOn } from '../endingArrivals';

describe('whether a trip takes riders on from a stop (CIV-6453)', () => {
  it('a trip running on only to a closed stop ends before it (LA Metro 40 at Patsaouras); no drop-off alone is not closed', () => {
    const ridesOn = makeRidesOn(new Map([['t', [
      { stop_sequence: '1', drop_off_type: '0' }, { stop_sequence: '2' }, { stop_sequence: '3', pickup_type: '1', drop_off_type: '1' },
    ]], ['loop', [{ stop_sequence: '1' }, { stop_sequence: '2', pickup_type: '0', drop_off_type: '1' }]]]));
    expect(ridesOn('loop', '1')).toBe(true);
    expect(ridesOn('t', '1')).toBe(true);
    expect(ridesOn('t', '2')).toBe(false);
  });
  it('a trip that calls at one bay and ends at another bay of the station leaves the stops before it, not the station or its bays', () => {
    const calls = (...stops: string[]) => stops.map((stop_id, i) => ({ stop_id, stop_sequence: i + 1 }));
    const ridesOn = makeRidesOn(new Map([['ends', calls('A', 'S1', 'S2')], ['through', calls('A', 'S1', 'S2', 'B')], ['loop', calls('S1', 'A', 'S2')], ['shuttle', calls('S1', 'S2', 'S2')], ['layover', [...calls('S1', 'S2'), { stop_id: 'Garage', stop_sequence: 3, pickup_type: '1', drop_off_type: '1' }]]]), new Map([['S1', 'S'], ['S2', 'S']]));
    expect(ridesOn('ends', 1, 'A')).toBe(true);
    expect(ridesOn('ends', 2, 'S')).toBe(false);
    // VTA 70 at Milpitas BART: every bus at the first bay pulls ahead to the next one and ends there, so the bay gives no line either (CIV-7591).
    expect(ridesOn('ends', 2, 'S1')).toBe(false);
    expect(ridesOn('through', 2, 'S1')).toBe(true);
    expect(ridesOn('loop', 1, 'S1')).toBe(true);
    expect(ridesOn('shuttle', 1, 'S1')).toBe(true);
    expect(ridesOn('ends', 3, 'S')).toBe(false);
    expect(ridesOn('through', 2, 'S')).toBe(true);
    expect(ridesOn('loop', 1, 'S')).toBe(true);
    // A shuttle inside one station still leaves it; a wait at its last stop, written as two rows, does not.
    expect(ridesOn('shuttle', 1, 'S')).toBe(true);
    expect(ridesOn('layover', 1, 'S')).toBe(true);
    expect(ridesOn('layover', 2, 'S')).toBe(false);
    expect(ridesOn('shuttle', 2, 'S')).toBe(false);
    expect(ridesOn('shuttle', 3, 'S')).toBe(false);
  });
});
