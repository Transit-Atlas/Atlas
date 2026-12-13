import { describe, expect, it } from 'vitest';
import { labelConvergingOrigins } from '../convergingOrigins';
import type { GtfsData } from '../../types/gtfs';

/**
 * CIV-5423 (Atlas-Internal#1622): TransLink Expo westbound weekdays start at King George (217 of 391 trips), Production Way
 * (79, 20%) and Braid (76, on the Production Way line). Production Way alone fell under MIN_TRIP_SHARE, so no origin rows were
 * drawn and the branch read under a 5-trip short turn's row ("to New Westminster: every 6"). A short turn starting on one
 * origin's own line, at a stop no other origin's line runs through, now counts with that origin.
 */
function feed(patterns: Array<{ shape: string; stops: string[]; trips: number; service?: string }>, stopIds: string[]): GtfsData {
  const trips: any[] = []; const stopTimes: any[] = [];
  for (const p of patterns) for (let i = 0; i < p.trips; i++) {
    const id = `${p.shape}-${p.service ?? 'WK'}-${i}`;
    trips.push({ trip_id: id, route_id: 'E', service_id: p.service ?? 'WK', direction_id: '1', trip_headsign: 'Waterfront', shape_id: p.shape });
    p.stops.forEach((stopId, seq) => stopTimes.push({ trip_id: id, stop_id: stopId, stop_sequence: String(seq + 1), arrival_time: '08:00:00', departure_time: '08:00:00' }));
  }
  return { agencies: [], routes: [{ route_id: 'E', route_short_name: 'Expo', route_type: '1' }], trips, stopTimes, calendar: CALENDAR, calendarDates: [], shapes: [],
    stops: stopIds.map((id, i) => ({ stop_id: id, stop_name: `Stop ${id}`, stop_lat: String(49.2 + i * 0.0036), stop_lon: '-122.9' })) } as unknown as GtfsData;
}
// A weekday service and a Saturday one, as the Expo Line's week: the whole week's share passes, the weekday's alone does not.
const day = (sid: string, on: string[]) => ({ service_id: sid, start_date: '20260101', end_date: '20271231', ...Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => [d, on.includes(d) ? '1' : '0'])) });
const CALENDAR = [day('WK', ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']), day('SA', ['saturday'])];
const ids = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const trunk = ids(10, 't'), kg = ids(6, 'k'), pw = ids(4, 'p'); // Production Way, Lougheed, Braid, Sapperton: 4 stops of its own, under OWN_START_MIN_STOPS

describe('a short turn on one origin\'s own line counts with it (CIV-5423)', () => {
  // Weekdays: King George 56, Production Way 20 (21%), Braid 20 on the Production Way line. Saturday: 40 and 30.
  const week = (extra: { shape: string; stops: string[]; trips: number }) => feed([
    { shape: 'KG', stops: [...kg, ...trunk], trips: 56 }, { shape: 'PW', stops: [...pw, ...trunk], trips: 20 }, { ...extra },
    { shape: 'KG', stops: [...kg, ...trunk], trips: 40, service: 'SA' }, { shape: 'PW', stops: [...pw, ...trunk], trips: 30, service: 'SA' },
  ], [...kg, ...pw, ...trunk]);
  const weekdayVariants = (g: GtfsData, shape: string) => new Set(g.trips.filter(t => t.shape_id === shape && t.service_id === 'WK').map(t => t.route_variant ?? null));

  it('Production Way plus its Braid trips make the second origin on weekdays, so both get rows', () => {
    const g = week({ shape: 'BR', stops: [...pw.slice(2), ...trunk], trips: 20 });
    labelConvergingOrigins(g);
    expect(weekdayVariants(g, 'KG')).toEqual(new Set(['from Stop k0']));
    expect(weekdayVariants(g, 'PW')).toEqual(new Set(['from Stop p0']));
    expect(weekdayVariants(g, 'BR')).toEqual(new Set(['from Stop p0']));
  });
  it("a short turn on the other origin's line counts with that one, so weekdays stay plain", () => {
    const g = week({ shape: 'TR', stops: [...kg.slice(4), ...trunk], trips: 20 });
    labelConvergingOrigins(g);
    expect(weekdayVariants(g, 'PW')).toEqual(new Set([null]));
  });
});
