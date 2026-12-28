import { describe, expect, it } from 'vitest';
import { directionStretches } from '../stretchDirections.js';
import { nightOnlyTrips } from '../stretchNight.js';
import { createMorningServes, nightPart, nightStopServed, stampNightPart } from '../nightPartStops.js';
import type { DirectionTrip, NextMorning } from '../tripSets.js';
import type { GeoJsonFeature } from '../geojson-types.js';

// A made-up line of ten stops, two minutes apart, about 0.7 miles between stops.
const STOPS = Array.from({ length: 10 }, (_, i) => `S${i}`);
const coord = (id: string): [number, number] => [40 + Number(id.slice(1)) * 0.01, -74];
let n = 0;
const trip = (start: number, from = 0, to = 9, pace = 2): DirectionTrip => ({
  tripId: `t${n++}`,
  visits: STOPS.slice(from, to + 1).map((stopId, i) => ({ stopId, minutes: start + (from + i) * pace, ...(i === to - from ? { final: true } : {}) })),
});
const every = (gap: number, start: number, end: number) => Array.from({ length: Math.floor((end - start) / gap) + 1 }, (_, i) => start + i * gap);
const DAY = every(30, 5 * 60, 25 * 60 + 30), NIGHT = every(30, 26 * 60, 28 * 60 + 30);
const direction = (trips: DirectionTrip[]) => {
  const d = directionStretches('R::0::Weekday', trips, coord, trips);
  const owls = nightOnlyTrips(trips);
  if (owls.length > 0) d.night = directionStretches('R::0::Weekday', owls, coord, trips, 'mostVisits');
  return d;
};
const own = createMorningServes([]);
const served = (d: ReturnType<typeof direction>, gap: number) => STOPS.map(stop => nightStopServed(d, gap, stop, own));

describe('CIV-7356: the stops a route\'s night buses serve', () => {
  it('leaves out the far end when the night buses turn back before it', () => {
    const d = direction([...DAY.map(t => trip(t)), ...NIGHT.map(t => trip(t, 0, 6))]);
    expect(served(d, 30)).toEqual([true, true, true, true, true, true, true, false, false, false]);
    expect(nightPart(STOPS, served(d, 30))).toEqual({ stops: STOPS.slice(0, 7), gap: true });
  });

  it('keeps the far end when the same buses reach it after 3:00', () => {
    // Fifteen minutes a stop: the 2:00 bus is at the last stop at 4:15, which fails the night rule on its own clock.
    const d = direction([...DAY.filter(t => t < 23 * 60), ...every(60, 23 * 60, 28 * 60)].map(t => trip(t, 0, 9, 15)));
    expect(served(d, 60).every(s => s === true)).toBe(true);
  });

  it('keeps a grade apart from a looser one: half the night buses go on, so the end is every 60, not every 30', () => {
    const d = direction([...DAY.map(t => trip(t)), ...NIGHT.map((t, i) => trip(t, 0, i % 2 ? 6 : 9)), trip(29 * 60)]);
    expect(served(d, 30).slice(7)).toEqual([false, false, false]);
    expect(served(d, 60).every(s => s === true)).toBe(true);
  });

  it('one stop alone never cuts the line, and a stop with no trips goes with the one before', () => {
    expect(nightPart(['a', 'b', 'c', 'd'], [true, false, true, true])).toEqual({ stops: ['a', 'b', 'c', 'd'], gap: false });
    expect(nightPart(['a', 'station', 'b', 'c'], [true, null, false, false])).toEqual({ stops: ['a', 'station'], gap: true });
  });

  it('counts a next morning\'s bus only at the stops that bus serves', () => {
    const next = new Map([['m1', [{ stopId: 'S4', minutes: 128 }, { stopId: 'S5', minutes: 130 }]]]);
    const serves = createMorningServes([undefined, next]);
    expect(serves(1, 'S4', 128, 'S5')).toBe(true);
    expect(serves(1, 'S4', 128, 'S9')).toBe(false);
    const evening = direction(DAY.filter(t => t < 24 * 60).map(t => trip(t)));
    const morning = NIGHT.map(t => trip(t - 1440, 0, 6));
    const at = (stop: string): NextMorning[] => [{ times: [...morning, ...DAY.filter(t => t < 720).map(t => trip(t))].flatMap(t => t.visits.filter(v => v.stopId === stop).map(v => v.minutes)).sort((a, b) => a - b) }];
    // The evening runs to 1:30 so the first night bus follows within the hour.
    const late = direction(DAY.map(t => trip(t)));
    for (const d of [evening, late]) {
      d.nextDaysAt = at;
      for (const st of [d.main, ...d.tails]) if (st) (st as { nextDays?: NextMorning[] }).nextDays = at(st.refStop);
    }
    const visits = new Map(morning.map(t => [t.tripId, t.visits]));
    const read = STOPS.map(stop => nightStopServed(late, 60, stop, createMorningServes([visits])));
    expect(read).toEqual([true, true, true, true, true, true, true, false, false, false]);
  });

  it('leaves out stops only the next morning\'s day buses call at, and still says nothing of a stop with no bus on either day', () => {
    // YRT 77 on a Sunday: no trip of the day calls on Centre Street, and Monday's first bus there is at 4:13 AM.
    const d = direction([...DAY, ...NIGHT].map(t => trip(t)));
    d.nextDaysAt = stop => [{ times: stop === 'nothing' ? [] : [253, 268, 283] }];
    d.calledThatDay = stop => stop === 'station';
    expect(nightStopServed(d, 90, 'centre', own)).toBe(false);
    expect(nightStopServed(d, 90, 'station', own)).toBeNull(); // TTC 320 at a station: its id has the day's calls, but no trip is counted under it
    expect(nightStopServed(d, 90, 'nothing', own)).toBeNull();
  });

  it('saves the stops but not the words when the part left out still passes every 60', () => {
    const d = direction([...DAY.map(t => trip(t)), ...NIGHT.map((t, i) => trip(t, 0, i % 2 ? 6 : 9)), trip(29 * 60)]);
    const lit = { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { stopOrder: STOPS, nightService30: true, nightService60: true, nightService90: true } } as unknown as GeoJsonFeature;
    stampNightPart([lit], { slotOf: () => ({ shortName: 'R', dirId: '0', day: 'Weekday' }), shapeStopsOf: () => [], stretchesOf: () => d, morningsOf: () => [] });
    expect(lit.properties.nightServicePartOfRoute).toBeUndefined();
    expect(lit.properties.nightServiceStops).toEqual({ 30: STOPS.slice(0, 7), 60: STOPS, 90: STOPS });
  });

  it('marks every lit row of the route-day, saves the stops by grade, and changes no grade', () => {
    const d = direction([...DAY.map(t => trip(t)), ...NIGHT.map(t => trip(t, 0, 6))]);
    const row = (props: Record<string, unknown>) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { stopOrder: STOPS, ...props } }) as unknown as GeoJsonFeature;
    const lit = row({ nightService30: true, nightService60: true, nightService90: true }), dark = row({ nightService30: false, nightService60: false, nightService90: false });
    const noList = row({ nightService60: true, nightService90: true, stopOrder: undefined });
    stampNightPart([lit, dark, noList], { slotOf: () => ({ shortName: 'R', dirId: '0', day: 'Weekday' }), shapeStopsOf: () => STOPS.map((stopId, i) => ({ stopId, t: i / 9 })), stretchesOf: () => d, morningsOf: () => [] });
    expect(lit.properties).toMatchObject({ nightService30: true, nightServicePartOfRoute: true, nightServiceStops: { 30: STOPS.slice(0, 7), 60: STOPS.slice(0, 7), 90: STOPS.slice(0, 7) } });
    expect(dark.properties.nightServicePartOfRoute).toBeUndefined();
    expect(lit.properties.nightServiceLine).toBeUndefined();
    expect(noList.properties.nightServiceStops).toEqual({ 60: STOPS.slice(0, 7), 90: STOPS.slice(0, 7) });
    expect(noList.properties.nightServiceLine).toMatchObject({ stops: STOPS });
  });
});
