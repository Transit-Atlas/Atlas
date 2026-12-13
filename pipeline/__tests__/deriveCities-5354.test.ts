import { describe, expect, it } from 'vitest';
import { citiesForAgency, CITY_MIN_STOP_SHARE, rankCitiesInBoundaries, type CityBoundary } from '../deriveCities';
import { canadaBoundaries, usBoundaries } from '../cityBoundaries';
import { cleanPlaceName } from '../../shared/placeNames';

// CIV-5354 (Atlas-Internal#1668): agency city lists named the nearest 50k+ city to each stop, so Community Transit
// read Shoreline, AC Transit Berkeley, Brampton listed Etobicoke and Vaughan, and TTC listed Toronto's neighbourhoods.
// They now count stops inside each city's official boundary, with a 5% floor.

/** A square boundary from (x, y), side 1 degree. */
const square = (name: string, x: number, y: number, hole = false): CityBoundary => ({
  name,
  polygons: [[
    [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]],
    ...(hole ? [[[x + 0.4, y + 0.4], [x + 0.6, y + 0.4], [x + 0.6, y + 0.6], [x + 0.4, y + 0.6], [x + 0.4, y + 0.4]] as Array<[number, number]>] : []),
  ]],
});
/** n stops inside the square at (x, y). */
const stopsIn = (x: number, y: number, n: number) => Array.from({ length: n }, (_, i) => ({ lon: x + 0.1 + (i % 7) * 0.01, lat: y + 0.1 + Math.floor(i / 7) * 0.01 }));

describe('rankCitiesInBoundaries (CIV-5354)', () => {
  it('ranks by stops inside each boundary and drops a neighbour under the 5% floor (Brampton keeps Mississauga, loses Caledon)', () => {
    const b = [square('Brampton, Ontario', 0, 0), square('Mississauga, Ontario', 1, 0), square('Caledon, Ontario', 2, 0)];
    const stops = [...stopsIn(0, 0, 87), ...stopsIn(1, 0, 8), ...stopsIn(2, 0, 3), { lon: 10, lat: 10 }];
    expect(CITY_MIN_STOP_SHARE).toBe(0.05);
    expect(rankCitiesInBoundaries(stops, b)).toEqual(['Brampton, Ontario', 'Mississauga, Ontario']);
  });

  it('names the city most stops sit in, not the one nearest a few (AC Transit: Oakland before Berkeley)', () => {
    const b = [square('Berkeley, California', 0, 0), square('Oakland, California', 1, 0)];
    expect(rankCitiesInBoundaries([...stopsIn(0, 0, 11), ...stopsIn(1, 0, 31)], b)[0]).toBe('Oakland, California');
  });

  it('leaves out a stop inside a hole', () => {
    expect(rankCitiesInBoundaries([{ lon: 0.5, lat: 0.5 }], [square('Donut, Ontario', 0, 0, true)])).toEqual([]);
  });
});

describe('citiesForAgency fallbacks (CIV-5354)', () => {
  it('uses the boundaries when any stop is inside one', () => {
    expect(citiesForAgency(stopsIn(0, 0, 3), [square('Everett, Washington', 0, 0)], ['Shoreline, Washington'])).toEqual({ cities: ['Everett, Washington'], source: 'boundaries' });
  });
  it('falls back to the nearest-gazetteer count where Atlas has no boundaries (Seattle)', () => {
    expect(citiesForAgency([{ lat: 47.6062, lon: -122.3321 }], [], [])).toMatchObject({ source: 'nearest', cities: ['Seattle, Washington'] });
  });
  it('keeps a hand-set list outside North America (Metz)', () => {
    expect(citiesForAgency([{ lat: 49.1193, lon: 6.1757 }], [], ['Metz, France'])).toEqual({ cities: ['Metz, France'], source: 'kept' });
  });
});

describe('cleanPlaceName (CIV-5354)', () => {
  it.each([
    ['Nashville-Davidson metropolitan government (balance)', 'Tennessee', 'Nashville, Tennessee'],
    ['Athens-Clarke County unified government (balance)', 'Georgia', 'Athens, Georgia'],
    ['Indianapolis city (balance)', 'Indiana', 'Indianapolis, Indiana'],
    ['Louisville/Jefferson County metro government (balance)', 'Kentucky', 'Louisville, Kentucky'],
    ['Boise City', 'Idaho', 'Boise, Idaho'],
    ['Greater Sudbury / Grand Sudbury', 'Ontario', 'Greater Sudbury, Ontario'],
    ['Wood Buffalo', 'Alberta', 'Fort McMurray, Alberta'],
    ['Oakland', 'California', 'Oakland, California'],
    ['Carson City', 'Nevada', 'Carson City, Nevada'],
  ])('%s, %s -> %s', (name, region, want) => {
    expect(cleanPlaceName(name, region)).toBe(want);
  });
});

describe('boundary records (CIV-5354)', () => {
  const poly = { type: 'Polygon' as const, coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] as Array<Array<[number, number]>> };
  it('names New York City by borough, so Queens buses read Queens', () => {
    const names = usBoundaries(
      [{ properties: { BASENAME: 'New York', STATE: '36' }, geometry: poly }, { properties: { BASENAME: 'Yonkers', STATE: '36' }, geometry: poly }],
      [{ properties: { BASENAME: 'Queens' }, geometry: poly }, { properties: { BASENAME: 'Staten Island' }, geometry: poly }],
    ).map(b => b.name);
    expect(names).toEqual(['Yonkers, New York', 'Queens, New York', 'Staten Island, New York']);
  });
  it('names a Canadian subdivision with its province', () => {
    expect(canadaBoundaries([{ properties: { CSDNAME: 'Toronto', PRUID: '35' }, geometry: poly }]).map(b => b.name)).toEqual(['Toronto, Ontario']);
  });
});
