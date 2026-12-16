import { describe, expect, it } from 'vitest';
import { hourTripsKey, tripsToday, type HourTrip, type HourTrips } from '../liveTripsToday';

// CIV-5473: the Live card's chart counts trips made, from recorded positions, never from the schedule.
const at = (lat: number): HourTrip['from'] => [lat, -79.4];
const trip = (lat: number, leftAt: number | null, r = '605'): HourTrip => ({ r, from: at(lat), seenAt: 1, leftAt });
const hour = (trips: Record<string, HourTrip>, recorded = 1): HourTrips => ({ trips: new Map(Object.entries(trips)), recorded });

describe("an agency's trips made today (CIV-5473)", () => {
  it('counts a trip once, in the hour it set off, however long it runs', () => {
    const d = tripsToday('yrt', null, [{ hour: 6, data: hour({ a: trip(43.6, 10) }) }, { hour: 7, data: hour({ a: trip(43.7, 20), b: trip(43.6, 30) }) }], 99);
    expect(d.byRoute['605']).toEqual({ 6: 1, 7: 1 });
  });
  it('leaves out a vehicle still waiting at its terminal, and counts it when it moves in a later hour', () => {
    const waiting = { hour: 6, data: hour({ a: trip(43.6, null) }) };
    expect(tripsToday('yrt', null, [waiting], 99).byRoute).toEqual({});
    expect(tripsToday('yrt', null, [waiting, { hour: 7, data: hour({ a: trip(43.65, null) }) }], 99).byRoute['605']).toEqual({ 7: 1 });
  });
  it("leaves out a trip already under way when the day starts: it is yesterday's", () => {
    expect(tripsToday('yrt', hour({ a: trip(43.6, 5) }), [{ hour: 6, data: hour({ a: trip(43.7, 10) }) }], 99).byRoute).toEqual({});
  });
  it('marks an hour with too few recordings instead of reading it as no service', () => {
    const d = tripsToday('yrt', null, [{ hour: 6, data: hour({}, 0.2) }, { hour: 7, data: hour({}, 1) }], 99);
    expect(d.notRecorded).toEqual([6]);
  });
  it("saves each agency's hour at its own address", () => {
    expect(hourTripsKey('yrt', Date.UTC(2026, 11, 14, 15) / 1000)).toBe(`hour-trips/yrt/2026-12-14/${Date.UTC(2026, 11, 14, 15) / 1000}.json`);
  });
});
