// CIV-7795: stop cards left out a route whose sign names no place ("ZUM MAIN SOUTHBOUND", "Blue Line"). The row is now named after
// the stop its buses end at.
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { branchNamesPlace, resolveBranchLabel } from '../format';
import { dropRowsThatOnlyEnd, endsOnlyAtStation } from '../endOnlyStationLines';
import { lineEndOf, rowEndStopId, rowLoopsBackTo, withStationStops } from '../rowEndStop';

const stops = new Map([['hub', { lat: 44.354, lon: -78.7407 }], ['mid', { lat: 44.36, lon: -78.75 }], ['last', { lat: 44.3525, lon: -78.7415 }], ['far', { lat: 44.4, lon: -78.8 }]]);
const row = (p: Partial<ShapeProperties>) => p as ShapeProperties;
const at = (id: string) => stops.get(id)!;

describe('the stop a row ends at (CIV-7795)', () => {
  it('is the last listed stop where the line ends there', () => {
    expect(rowEndStopId(row({ stopOrder: ['hub', 'mid'] }), at('mid'), stops)).toBe('mid');
  });
  it('is the first stop of a loop, whose list ends one stop short (Lindsay Blue Line)', () => {
    const loop = row({ stopOrder: ['hub', 'mid', 'last'] });
    expect(rowEndStopId(loop, at('hub'), stops)).toBe('hub');
    expect(rowLoopsBackTo(loop, 'hub', new Set(['hub']))).toBe(true);
    expect(rowLoopsBackTo(loop, 'hub', new Set(['mid']))).toBe(false);
    expect(rowLoopsBackTo(row({ stopOrder: ['hub', 'mid'] }), 'mid', new Set(['mid']))).toBe(false);
  });
  it('is a loop too at another platform of the hub, and for a lone trip that leaves the stop it ends at', () => {
    expect(rowLoopsBackTo(row({ stopOrder: ['hub', 'mid'] }), 'gate2', new Set(['hub', 'gate2']))).toBe(true);
    expect(rowLoopsBackTo(row({ stopLoneDepartures: { hub: [600] } }), 'hub', new Set(['hub']))).toBe(true);
    expect(rowLoopsBackTo(row({ stopLoneDepartures: { mid: [600] } }), 'hub', new Set(['hub']))).toBe(false);
  });
  it('is the stop at the end of the line for a row of lone trips, which has no list, and where the list stops well short', () => {
    expect(rowEndStopId(row({}), at('far'), stops)).toBe('far');
    expect(rowEndStopId(row({ stopOrder: ['hub', 'mid'] }), at('far'), stops)).toBe('far');
  });
  it('keeps the pipeline\'s own end, and reads the saved one where the row has no line (Atlas Studio)', () => {
    expect(rowEndStopId(row({ stopOrder: ['hub', 'mid'], endStopId: 'far' }), at('hub'), stops)).toBe('far');
    expect(rowEndStopId(row({ stopOrder: ['hub', 'mid', 'last'], lineEndStopId: 'hub' }), null, stops)).toBe('hub');
    expect(rowEndStopId(row({ stopOrder: ['hub', 'mid'] }), null, stops)).toBe('mid');
  });
  it('goes on past a turn-back its list stops at, where it has figures there and another day lists the rest (Brampton 11 on Sundays)', () => {
    const sunday = row({ routeId: '11', directionId: 1, headsign: 'STEELES WESTBOUND', stopOrder: ['hub', 'mid'], stopHeadways: { hub: 20, mid: 20, last: 40 } });
    const weekday = row({ routeId: '11', directionId: 1, headsign: 'STEELES WESTBOUND', stopOrder: ['hub', 'mid', 'last', 'far'] });
    expect(rowEndStopId(sunday, at('mid'), stops, [sunday, weekday])).toBe('far');
    expect(rowEndStopId({ ...sunday, stopHeadways: { hub: 20, mid: 20 } }, at('mid'), stops, [weekday])).toBe('mid');
    expect(rowEndStopId(sunday, at('mid'), stops, [{ ...weekday, headsign: 'STEELES WB' }])).toBe('mid');
  });
  it('leaves a loop\'s end alone, whatever another day lists', () => {
    const loop = row({ routeId: 'b', directionId: 0, headsign: 'Blue Line', stopOrder: ['hub', 'mid', 'last'], stopHeadways: { hub: 60, mid: 60, last: 60 } });
    expect(rowEndStopId(loop, at('hub'), stops, [loop, { ...loop }])).toBe('hub');
  });
  it('counts the other platforms of the station as the same place', () => {
    const point = (stopId: string, parentStation?: string) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [0, 0] }, properties: { stopId, parentStation } });
    const all = [point('bay1', 'terminal'), point('bay2', 'terminal'), point('street'), point('terminal')];
    expect([...withStationStops(new Set(['bay1']), all)].sort()).toEqual(['bay1', 'bay2', 'terminal']);
    expect([...withStationStops(new Set(['street']), all)]).toEqual(['street']);
  });
  it('leaves out a row whose one bus in that part of the day ends there, by name (StarMetro F at Appleyard and Jackson Bluff)', () => {
    const routes = () => new Map([['F', { branches: new Map([['1::', { rKey: 'starmetro::F', stopId: 'STARNB' }]]) }], ['Night 3', { branches: new Map([['1::', { rKey: 'starmetro::Night 3', stopId: 'STARNB' }]]) }]]);
    const evening = routes(), midday = routes();
    dropRowsThatOnlyEnd(evening, 'Weekday', 'evening');
    dropRowsThatOnlyEnd(midday, 'Weekday', 'midday');
    expect([...evening.keys()]).toEqual(['Night 3']);
    expect([...midday.keys()]).toEqual(['F', 'Night 3']);
    expect(endsOnlyAtStation({ slug: 'starmetro', stopId: 'STARNB' }, 'starmetro', 'F', 'Weekday', 'evening')).toBe(true);
  });
  it('reads where a line ends', () => {
    expect(lineEndOf({ type: 'LineString', coordinates: [[1, 2], [3, 4]] })).toEqual({ lon: 3, lat: 4 });
    expect(lineEndOf(null)).toBeNull();
  });
});

describe('the name of a row whose sign names no place (CIV-7795)', () => {
  const zum = { shortName: '502', longName: 'Zum Main', directionId: 1 };
  it('knows a sign with only the route\'s name or a direction from one with a place', () => {
    for (const [sign, short, long] of [['ZUM MAIN SOUTHBOUND', '502', 'Zum Main'], ['AZALEA - EASTBOUND', 'A', 'AZALEA'], ['Brecksville', '77', 'Brecksville'], [null, '108', 'Financial Express']] as const) expect(branchNamesPlace(sign, short, long)).toBe(false);
    expect(branchNamesPlace('Kipling Station', '45', 'Kipling')).toBe(true);
  });
  it('is the last stop, without its bay, also where that is the route\'s own name', () => {
    expect(resolveBranchLabel({ ...zum, headsign: 'ZUM MAIN SOUTHBOUND', endStopName: 'Mississauga CC Terminal Bay 3' })).toBe('to Mississauga CC Terminal');
    expect(resolveBranchLabel({ shortName: '12A', longName: 'GEORGIAN MALL', headsign: 'GEORGIAN MALL', endStopName: 'Georgian Mall' })).toBe('to Georgian Mall');
  });
  it('leaves off the side of the street the stop is on (Guelph 99)', () => {
    expect(resolveBranchLabel({ shortName: '99', longName: 'Mainline', headsign: 'Mainline Northbound', endStopName: 'Woodlawn Smart Centres northbound' })).toBe('to Woodlawn Smart Centres');
  });
  it('is never "Direction 1" where the last stop is known', () => {
    expect(resolveBranchLabel({ ...zum, headsign: 'ZUM MAIN SOUTHBOUND', multipleDirections: true, endStopName: 'Mississauga CC Terminal' })).toBe('to Mississauga CC Terminal');
  });
  it('says a loop comes back to the stop being read', () => {
    expect(resolveBranchLabel({ shortName: 'Blue', longName: 'Blue Line', headsign: 'Blue Line', stopName: 'Transit Hub', loopsHere: true })).toBe('loops back here');
  });
  it('leaves a sign that names a place alone', () => {
    expect(resolveBranchLabel({ shortName: '45', longName: 'Kipling', headsign: 'Steeles', endStopName: 'Steeles Ave at Kipling' })).toBe('to Steeles');
  });
});
