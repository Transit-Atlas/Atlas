import { describe, expect, it } from 'vitest';
import { addOffListDepartures } from '../loneTripStops';

// CIV-5720 (#1798): Centro Sy 86 toward Hub, weekday, at W Taft Rd & Henry Clay Blvd (1852): the feed has 8 departures, the
// row listed only its 4 lone ones (6:23, 7:02, 12:47, 3:20 PM). The others (8:22, 11:22, 4:50 and 5:50 PM) were on no row's
// stop list: two merged one-trip patterns lost the dedupe, and the surviving 2-trip row has no stopOrder.
const st = (stop_id: string, seq: number, t: string, pickup_type?: string) => ({ stop_id, stop_sequence: seq, departure_time: t, pickup_type });
const trip = (start: string, at1852: string) => [st('7845', 1, start), st('1852', 2, at1852), st('17659', 3, '23:00:00')];
const group = (inGroup = true) => [{ shortName: 'Sy 86', dirId: '1', dayType: 'Weekday', inGroup }];
const slot = { shortName: 'Sy 86', dirId: '1', day: 'Weekday' };
const m = (h: number, min: number) => h * 60 + min;

describe('a stop no row lists counts every trip the route makes there (CIV-5720)', () => {
  it('Centro 1852: the row lists all 8 weekday departures, not only its 4 lone ones', () => {
    const lone = [m(6, 23), m(7, 2), m(12, 47), m(15, 20)];
    const row = { properties: { stopOrder: [] as string[], stopLoneDepartures: { '1852': [...lone] } as Record<string, number[]> } };
    const times: [string, string][] = [['06:15:00', '06:23:00'], ['06:55:00', '07:02:00'], ['08:15:00', '08:22:00'], ['11:15:00', '11:22:00'],
      ['12:38:00', '12:47:00'], ['15:10:00', '15:20:00'], ['16:41:00', '16:50:00'], ['17:41:00', '17:50:00']];
    const stopTimes = new Map(times.map(([s, a], i) => [`t${i}`, trip(s, a)]));
    const groups = new Map(times.map((_, i) => [`t${i}`, group()]));
    addOffListDepartures([[row, slot]], groups, stopTimes);
    expect(row.properties.stopLoneDepartures['1852']).toEqual([...lone, m(8, 22), m(11, 22), m(16, 50), m(17, 50)].sort((a, b) => a - b));
    // The trip's last stop is an arrival, not a boarding: never listed.
    expect(row.properties.stopLoneDepartures['17659']).toBeUndefined();
  });

  it('a stop a row lists is untouched, so a row\'s own count there (CIV-4834) never changes', () => {
    const row = { properties: { stopOrder: ['7845', '1852', '17659'] } as Record<string, unknown> };
    addOffListDepartures([[row, slot]], new Map([['t0', group()]]), new Map([['t0', trip('08:15:00', '08:22:00')]]));
    expect(row.properties.stopLoneDepartures).toBeUndefined();
  });

  it('leaves out trips not on the day\'s trip set, drop-off-only stop times and frequency templates', () => {
    const row = { properties: { stopOrder: [] as string[] } as Record<string, unknown> };
    const stopTimes = new Map([
      ['off', trip('08:15:00', '08:22:00')],
      ['drop', [st('7845', 1, '09:00:00'), st('1852', 2, '09:07:00', '1'), st('17659', 3, '09:30:00')]],
      ['tmpl', trip('10:15:00', '10:22:00')],
    ]);
    const groups = new Map([['off', group(false)], ['drop', group()], ['tmpl', group()]]);
    addOffListDepartures([[row, slot]], groups, stopTimes, new Set(['tmpl']));
    expect((row.properties.stopLoneDepartures as Record<string, number[]>)['1852']).toBeUndefined();
    expect((row.properties.stopLoneDepartures as Record<string, number[]>)['7845']).toEqual([m(9, 0)]);
  });

  it('with two rows and neither holding the stop, it can\'t tell whose trips they are and lists none', () => {
    const a = { properties: { stopOrder: ['x'] } as Record<string, unknown> };
    const b = { properties: { stopOrder: ['y'] } as Record<string, unknown> };
    addOffListDepartures([[a, slot], [b, slot]], new Map([['t0', group()]]), new Map([['t0', trip('08:15:00', '08:22:00')]]));
    expect(a.properties.stopLoneDepartures).toBeUndefined();
    expect(b.properties.stopLoneDepartures).toBeUndefined();
  });
});
