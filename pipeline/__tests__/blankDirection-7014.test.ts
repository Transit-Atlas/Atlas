import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { synthesizeMissingDirections } from '../synthesize-directions';
import { headsignsFromSameStops } from '../transforms/same-stops-headsigns';

type T = { id: string; dir?: string; stops: string[]; headsign?: string; route?: string };
const feed = (trips: T[]): GtfsData => ({
  agencies: [], calendar: [], calendarDates: [], shapes: [], frequencies: [],
  routes: [{ route_id: 'A', route_short_name: 'A', route_long_name: 'Route A', route_type: '3' }],
  stops: [...new Set(trips.flatMap(t => t.stops))].map(id => ({ stop_id: id, stop_name: `Stop ${id}`, stop_lat: '44.8', stop_lon: '-68.7' })),
  trips: trips.map(t => ({ trip_id: t.id, route_id: t.route ?? 'A', service_id: 'wk', trip_headsign: t.headsign ?? '', direction_id: t.dir ?? '' })),
  stopTimes: trips.flatMap(t => t.stops.map((stop_id, i) => ({ trip_id: t.id, stop_id, stop_sequence: String(i + 1), arrival_time: `0${6 + i}:00:00`, departure_time: `0${6 + i}:00:00` }))),
}) as unknown as GtfsData;
const dirs = (g: GtfsData) => Object.fromEntries(synthesizeMissingDirections(g).trips.map(t => [t.trip_id, t.direction_id]));

describe('a route that labels only some trips: a trip its stops can\'t place reads direction 0 (CIV-7014)', () => {
  it('still places a trip by its own stops when another trip of the route can\'t be placed (Cecil Transit GC)', () => {
    expect(dirs(feed([
      { id: 'labelled', dir: '1', stops: ['ches', 'a', 'b', 'judy'] },
      { id: 'back', stops: ['judy', 'c', 'd', 'ches'] },
      { id: 'elsewhere', stops: ['x', 'y', 'z'] }, { id: 'elsewhere2', stops: ['p', 'q', 'w'] },
    ]))).toEqual({ labelled: '1', back: '0', elsewhere: '0', elsewhere2: '0' });
  });

  it('keeps a trip over part of a round trip with the round trip (St. Lawrence 69, 18:05 to Canton)', () => {
    const loop = ['walmart', 'save', 'liberty', 'burns', 'suny', 'westgate', 'save2', 'walmart'];
    const trips = [
      { id: 'labelled', dir: '0', stops: ['arc', 'suny', 'save2', 'walmart'] },
      { id: 'loop', dir: '0', stops: loop },
      { id: 'evening', stops: ['walmart', 'save2', 'liberty', 'burns', 'suny', 'westgate', 'save'] },
    ];
    expect(dirs(feed(trips)).evening).toBe('0');
    // With no round trip on the route, a trip running the stops the other way is still the other direction.
    expect(dirs(feed([trips[0], { id: 'evening', stops: ['walmart', 'save2', 'suny', 'arc2'] }])).evening).toBe('1');
  });

  it('writes 0, never a blank, when the stops say nothing or two labelled trips disagree', () => {
    expect(dirs(feed([
      { id: 'out', dir: '0', stops: ['a', 'b', 'c', 'd'] },
      { id: 'in', dir: '1', stops: ['p', 'q', 'r', 's'] },
      { id: 'elsewhere', stops: ['x', 'y', 'z'] },
      { id: 'both', stops: ['a', 'b', 'c', 'p', 'q', 'r'] },
    ]))).toMatchObject({ elsewhere: '0', both: '0' });
  });

  it('leaves a labelled trip alone, whatever its stops say', () => {
    expect(dirs(feed([
      { id: 'one', dir: '0', stops: ['a', 'b', 'c'] }, { id: 'odd', dir: '0', stops: ['c', 'b', 'a'] }, { id: 'blank', stops: ['a', 'b', 'c'] },
    ]))).toMatchObject({ one: '0', odd: '0' });
  });
});

describe('a route listed in keepBlankDirections (CIV-6277, St. Lawrence 71)', () => {
  const trips = [{ id: 'labelled', dir: '1', stops: ['ches', 'a', 'b', 'judy'] }, { id: 'back', stops: ['judy', 'c', 'd', 'ches'] }];
  it('keeps its trips with no direction as the feed has them, and changes no other route', () => {
    expect(dirs({ ...feed(trips), keepBlankDirections: ['A'] })).toEqual({ labelled: '1', back: '' });
    expect(dirs({ ...feed(trips), keepBlankDirections: ['B'] })).toEqual({ labelled: '1', back: '0' });
  });
});

describe('headsignsFromSameStops (CIV-7014, GPTC R4)', () => {
  const names = (g: GtfsData, routes: string[]) => Object.fromEntries(headsignsFromSameStops(g, routes).gtfs.trips.map(t => [t.trip_id, t.trip_headsign]));
  it('gives an unnamed trip the name its route uses over exactly the same stops', () => {
    expect(names(feed([
      { id: 'named', stops: ['a', 'b', 'c'], headsign: 'Walmart' }, { id: 'ten', stops: ['a', 'b', 'c'] }, { id: 'back', stops: ['c', 'b', 'a'] },
    ]), ['A'])).toEqual({ named: 'Walmart', ten: 'Walmart', back: '' });
  });
  it('leaves it unnamed when those stops carry two names, on a route not listed, or on another route\'s stops', () => {
    const two = [{ id: 'x', stops: ['a', 'b'], headsign: 'One' }, { id: 'y', stops: ['a', 'b'], headsign: 'Two' }, { id: 'z', stops: ['a', 'b'] }];
    expect(names(feed(two), ['A']).z).toBe('');
    const other = [{ id: 'x', stops: ['a', 'b'], headsign: 'One' }, { id: 'z', stops: ['a', 'b'] }];
    expect(names(feed(other), ['B']).z).toBe('');
    expect(names(feed([{ ...other[0], route: 'B' }, other[1]]), ['A', 'B']).z).toBe('');
  });
});
