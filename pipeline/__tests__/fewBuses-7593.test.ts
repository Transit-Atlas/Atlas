/** CIV-7593: the build saves a line's own buses at a stop only where 1 or 2 of them leave in a part of the day, read from each trip. */
import { describe, expect, it } from 'vitest';
import { attachStopEdges, extractStopEdges } from '../../shared/stopEdges.js';
import { applyFewBuses } from '../fewBuses.js';

type Trip = { id: string; to: string; stops: [string, string, string?][]; day?: string; inHeadsign?: boolean };
const row = (headsign: string) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { routeId: '34', directionId: 0, day: 'Weekday', headsign } }) as never as { properties: Record<string, any> };

function build(trips: Trip[], signs = ['PENN'], more: { templates?: string[]; parents?: [string, string][]; unlisted?: string[]; lone?: Record<string, number[]> } = {}) {
  const rows = signs.map(sign => {
    const r = row(sign), stops = trips.filter(t => t.to === sign).flatMap(t => t.stops.map(([id]) => id));
    // As Brampton's build has it: a line left off a stop's card can still hold the stop's longest wait.
    r.properties[more.unlisted?.includes(sign) ? 'stopPeriodCoverageHeadways' : 'stopHeadways'] = Object.fromEntries(stops.map(id => [id, {}]));
    if (more.lone?.[sign]) { delete r.properties.stopHeadways; r.properties.stopLoneDepartures = { 1698: more.lone[sign] }; }
    return r;
  }), slot = { shortName: '34', dirId: '0', day: 'Weekday' };
  applyFewBuses({
    slots: rows.map(r => [r, slot]) as never,
    destinationOf: f => (f.properties as { headsign: string }).headsign,
    tripGroupByTripId: new Map(trips.map(t => [t.id, [{ shortName: '34', dirId: '0', dayType: t.day ?? 'Weekday', headsign: t.to, inHeadsign: t.inHeadsign ?? true }]])) as never,
    stopTimesByTripId: new Map(trips.map(t => [t.id, t.stops.map(([stop_id, departure_time, pickup_type], i) => ({ stop_id, stop_sequence: i, departure_time, pickup_type }))])),
    templateTripIds: new Set(more.templates), childToParent: new Map(more.parents),
  });
  return rows;
}
const at = (times: string[], to = 'PENN', stop = '1698'): Trip[] => times.map(t => ({ id: `${to}${t}`, to, stops: [[stop, t], ['end', '23:59']] }));
const minutes = (r: { properties: Record<string, any> }, stop = '1698') => Object.fromEntries(Object.entries(r.properties.stopFewBuses?.[stop] ?? {}).map(([k, v]) => [k, (v as { minute: number }[]).map(b => b.minute)]));

describe('applyFewBuses', () => {
  it('NJ Transit 34 to Newark Penn Station at 1698: 7 midday buses, so nothing is saved; its 1 in the evening is', () => {
    const [penn] = build(at(['09:19:00', '09:41:00', '10:07:00', '12:24:00', '12:52:00', '13:12:00', '13:35:00', '19:10:00']));
    expect(minutes(penn)).toEqual({ evening: [1150] });
    expect(penn.properties.stopFewBuses['1698'].evening).toEqual([{ minute: 1150, trip: 'PENN19:10:00', destination: 'PENN' }]);
  });
  it('2 buses are saved, 3 are not, and two in the same minute are one', () => {
    expect(minutes(build(at(['15:32:00', '16:36:00']))[0])).toEqual({ pmPeak: [932, 996] });
    expect(minutes(build(at(['15:32:00', '16:36:00', '17:00:00']))[0])).toEqual({});
    expect(minutes(build(at(['15:32:00', '15:32:20', '16:36:00']))[0])).toEqual({ pmPeak: [932, 996] });
  });
  it('each line has only its own buses', () => {
    const [penn, south] = build([...at(['09:19:00']), ...at(['09:30:00', '10:30:00'], 'SOUTH')], ['PENN', 'SOUTH']);
    expect([minutes(penn), minutes(south)]).toEqual([{ midday: [559] }, { midday: [570, 630] }]);
  });
  it('buses to a place with no line at the stop count with the ones there (Brampton 18 at 00000230, Sunday late)', () => {
    const trips = [...at(['23:01:00'], 'DIXIE SOUTH'), ...at(['23:19:00', '23:50:00'], 'BRAMALEA TERMINAL')], signs = ['DIXIE SOUTH', 'BRAMALEA TERMINAL'];
    expect(build(trips, signs, { unlisted: ['BRAMALEA TERMINAL'] }).map(r => minutes(r))).toEqual([{}, {}]);
    expect(build(trips, ['DIXIE SOUTH']).map(r => minutes(r))).toEqual([{}]);
    expect(build(trips.slice(0, 2), ['DIXIE SOUTH']).map(r => minutes(r))).toEqual([{ late: [1381] }]);
    // With its own line there, each says its own trips.
    expect(build(trips, signs).map(r => minutes(r))).toEqual([{ late: [1381] }, { late: [1399, 1430] }]);
  });
  it('a line with only lone buses at the stop is there just when they are (CTtransit 83 at 8315: McKee St\'s line is an evening bus)', () => {
    const trips = [...at(['06:48:00', '19:11:00'], 'CT STATE'), ...at(['06:09:00', '07:29:00', '07:49:00', '18:39:00'], 'MCKEE')];
    const morning = (lone: number[]) => build(trips, ['CT STATE', 'MCKEE'], { lone: { MCKEE: lone } }).map(r => minutes(r).amPeak);
    expect(morning([1119])).toEqual([undefined, undefined]);
    expect(morning([369, 449, 469])).toEqual([[408], undefined]);
  });
  it('a bus that ends here, only lets people off, or runs on another day is not one that leaves', () => {
    const trips: Trip[] = [...at(['15:10:00']), { id: 'e', to: 'PENN', stops: [['x', '15:00:00'], ['1698', '15:20:00']] }, { id: 'd', to: 'PENN', stops: [['1698', '15:30:00', '1'], ['end', '16:00:00']] },
      { ...at(['15:40:00'])[0], day: 'Sunday' }, { ...at(['15:50:00'])[0], inHeadsign: false }];
    expect(minutes(build(trips)[0])).toEqual({ pmPeak: [910] });
  });
  it('a stop where a bus has no known time, or only a template\'s, saves nothing', () => {
    expect(minutes(build([...at(['15:10:00']), { id: 'n', to: 'PENN', stops: [['1698', ''], ['end', '16:00:00']] }])[0])).toEqual({});
    expect(minutes(build(at(['15:10:00']), ['PENN'], { templates: ['PENN15:10:00'] })[0])).toEqual({});
  });
  it('a stop where a bus has no time names the line\'s trips there that can fall in the same part of the day (Glendale Beeline 3 at Harvard & Louise)', () => {
    const trips: Trip[] = [{ id: 'own', to: 'PENN', stops: [['269', '19:30:00'], ['170', ''], ['end', '21:10:00']] },
      { id: 'other', to: 'PENN', stops: [['x', '18:40:00'], ['170', ''], ['269', '19:50:00']] }, { id: 'noon', to: 'PENN', stops: [['x', '11:40:00'], ['170', ''], ['269', '12:50:00']] }];
    const [r] = build(trips);
    expect([minutes(r, '269'), r.properties.stopUntimedBuses]).toEqual([{ evening: [1170] }, { 170: { evening: ['own', 'other'], pmPeak: ['other'], midday: ['noon'] } }]);
    const file = extractStopEdges([r] as never), [back] = attachStopEdges([row('PENN')] as never[], file, ['269', '170']) as { properties: Record<string, any> }[];
    expect([r.properties.stopUntimedBuses, back.properties.stopUntimedBuses['170'] === undefined]).toEqual([undefined, false]);
  });
  it('a loop\'s second call counts in the part of the day it falls in, and once in each (Broward 15 at 3862: 5:50 and 6:00, then 6:55 and 8:00 AM)', () => {
    const loop = (id: string, first: string, second: string): Trip => ({ id, to: 'PENN', stops: [['1698', first], ['x', first], ['1698', second], ['end', '23:59']] });
    const two = [loop('b', '06:55:00', '07:05:00'), loop('c', '08:00:00', '08:10:00')];
    expect(minutes(build(two)[0])).toEqual({ amPeak: [415, 480] });
    expect(minutes(build([loop('a', '05:50:00', '06:00:00'), ...two])[0]).amPeak).toBeUndefined();
  });
  it('a station\'s platforms are counted together: 2 at one and 1 at the other is 3', () => {
    const parents: [string, string][] = [['p1', 'S'], ['p2', 'S']];
    const two = [...at(['15:10:00', '15:40:00'], 'PENN', 'p1')], [r] = build(two, ['PENN'], { parents });
    expect(minutes(r, 'p1')).toEqual({ pmPeak: [910, 940] });
    expect(build([...two, ...at(['16:10:00'], 'PENN', 'p2')], ['PENN'], { parents })[0].properties.stopFewBuses).toBeUndefined();
  });
  it('after midnight: a night\'s last two buses, written either way, are its late ones, and the night has none of its own', () => {
    expect(minutes(build(at(['23:27:00', '24:02:00', '26:30:00']))[0])).toEqual({ late: [1407, 1442] });
    expect(minutes(build(at(['23:27:00', '00:02:00']))[0])).toEqual({ late: [1407, 1442] });
  });
});

describe('the stop-edges file', () => {
  it('holds the buses, lists each trip once, and gives them back at the stops asked for', () => {
    const rows = build([{ id: 'T', to: 'PENN', stops: [['a', '15:10:00'], ['b', '15:20:00'], ['end', '16:00:00']] }]), before = structuredClone(rows[0].properties.stopFewBuses);
    const file = extractStopEdges(rows);
    expect(rows[0].properties.stopFewBuses).toBeUndefined();
    expect(file.fewBuses?.trip).toEqual(['T']);
    const back = attachStopEdges(rows, JSON.parse(JSON.stringify(file)), ['a']);
    expect((back[0].properties as Record<string, unknown>).stopFewBuses).toEqual({ a: before.a });
    expect(attachStopEdges(rows, file, ['z'])[0]).toBe(rows[0]);
  });
  it('gives back every stop of a line\'s trips, in time order, whichever trip was listed first', () => {
    const trip = (id: string, a: string, b: string): Trip => ({ id, to: 'PENN', stops: [['a', a], ['b', b], ['end', '18:55:00']] });
    const rows = build([trip('late', '17:10:00', '17:02:00'), trip('early', '15:10:00', '15:25:00')]), before = structuredClone(rows[0].properties.stopFewBuses);
    expect(before.b.pmPeak.map((b: { minute: number }) => b.minute)).toEqual([925, 1022]);
    const back = attachStopEdges(rows, JSON.parse(JSON.stringify(extractStopEdges(rows))), ['a', 'b']);
    expect((back[0].properties as Record<string, unknown>).stopFewBuses).toEqual(before);
  });
  it('a file built before it reads as none saved', () => {
    const rows = build([]);
    expect(extractStopEdges(rows)).toEqual({ version: 1, edges: {} });
  });
});
