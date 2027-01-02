import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AREA_SAME_PLACE_METERS, areasForStops, inAreaBoundary, type AreaBoundaries } from '../areaBoundaries';
import { areaAgencySummaries } from '../areaPages';
import type { AgencyPageSummary } from '../agencyPages';

// A square "metro" with a hole (a lake), and a second area to its east.
const square = (x0: number, y0: number, x1: number, y1: number): Array<[number, number]> => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const boundaries: AreaBoundaries = {
  metro: { bbox: [0, 0, 10, 10], polygons: [[square(0, 0, 10, 10), square(4, 4, 6, 6)]] },
  east: { bbox: [0, 20, 10, 30], polygons: [[square(20, 0, 30, 10)]] },
};

describe('area boundaries (CIV-274)', () => {
  it('is inside the outline and outside its holes', () => {
    expect(inAreaBoundary(2, 2, boundaries.metro)).toBe(true);
    expect(inAreaBoundary(5, 5, boundaries.metro)).toBe(false);
    expect(inAreaBoundary(15, 5, boundaries.metro)).toBe(false);
  });
  it(`counts a route in an area with 2+ stops inside, not with a single terminal stop`, () => {
    // Fraser Valley 66 to Lougheed: two stops in the metro, the rest outside.
    expect(areasForStops([[1, 1], [2, 2], [15, 5], [25, 5], [26, 5]], boundaries)).toEqual(['east', 'metro']);
    // A ferry or coach terminal: one stop clips the edge.
    expect(areasForStops([[9, 9], [25, 5], [26, 5]], boundaries)).toEqual(['east']);
  });
  it(`counts stops within ${AREA_SAME_PLACE_METERS} m of each other as one place`, () => {
    const coast: AreaBoundaries = { vancouver: { bbox: [48.9, -123.4, 49.5, -122.4], polygons: [[square(-123.4, 48.9, -122.4, 49.5)]] } };
    // BC Ferries Southern Gulf Islands: Tsawwassen's terminal, stop and Berth 2 (within 200 m) are one place.
    const tsawwassen: Array<[number, number]> = [[-123.13033, 49.00689], [-123.13227, 49.00662], [-123.12942, 49.00621]];
    expect(areasForStops([...tsawwassen, [-123.5, 48.85]], coast)).toEqual([]);
    // Bowen Island: Horseshoe Bay and Snug Cove are two places 4.5 km apart.
    expect(areasForStops([[-123.27251, 49.37401], [-123.27161, 49.37599], [-123.3321, 49.37964]], coast)).toEqual(['vancouver']);
    // A chain of stops 200 m apart covers more than one place, whatever order they are listed in.
    const chain: Array<[number, number]> = [0, 1, 2].map(i => [-123.1 + i * 0.00275, 49.26]);
    expect(areasForStops(chain, coast)).toEqual(['vancouver']);
    expect(areasForStops([chain[1], chain[0], chain[2]], coast)).toEqual(['vancouver']);
    expect(areasForStops([chain[0], chain[1], [-123.5, 48.85]], coast)).toEqual([]);
    // Bus stops about 300 m apart along a street are separate places.
    expect(areasForStops([[-123.1, 49.26], [-123.096, 49.26]], coast)).toEqual(['vancouver']);
  });
  it('counts a route with every stop inside, however short it is (CIV-7939)', () => {
    const area: AreaBoundaries = { pittsburgh: { bbox: [40, -80.5, 41, -79.5], polygons: [[square(-80.5, 40, -79.5, 41)]] } };
    expect(areasForStops([[-80.01803, 40.44013], [-80.01947, 40.43851]], area)).toEqual(['pittsburgh']); // Duquesne Incline
    expect(areasForStops([[-80.0061, 40.43137], [-80.0049, 40.43256]], area)).toEqual(['pittsburgh']); // Monongahela Incline
    // One stop, even listed twice at the same point, stays out.
    expect(areasForStops([[-80.0061, 40.43137]], area)).toEqual([]);
    expect(areasForStops([[-80.0061, 40.43137], [-80.0061, 40.43137]], area)).toEqual([]);
    expect(areasForStops([], area)).toEqual([]);
    // A ferry with two berths at Horseshoe Bay and its other end outside the area only touches it.
    const coast: AreaBoundaries = { vancouver: { bbox: [48.9, -123.4, 49.5, -122.4], polygons: [[square(-123.4, 48.9, -122.4, 49.5)]] } };
    expect(areasForStops([[-123.27251, 49.37401], [-123.27161, 49.37599], [-123.95, 49.19]], coast)).toEqual([]);
  });
});

describe('the Montréal area page lists its public exo agencies', () => {
  const montreal = JSON.parse(readFileSync(resolve(__dirname, '../../config/areas/montreal.json'), 'utf8')) as { agencies: string[] };
  it('includes exo-chambly, exo-lassomption and exo-sainte-julie, and not the one held back as mac-only', () => {
    expect(montreal.agencies).toContain('exo-chambly');
    expect(montreal.agencies).toContain('exo-lassomption');
    expect(montreal.agencies).toContain('exo-sainte-julie');
    expect(montreal.agencies).not.toContain('exo-sorel-varennes');
  });
});

describe('areaAgencySummaries counts routes where they run (CIV-274)', () => {
  const route = (name: string, areas?: string[]) => ({ name, longName: null, mode: 3, midday: 15, am: 15, pm: 15, evening: 30, overnight: null, ...(areas ? { areas } : {}) });
  const agency = (slug: string, routes: ReturnType<typeof route>[]) => ({ slug, name: slug, displayName: slug, city: '', routeCount: routes.length, routes, span: null, lastRefreshedAt: null }) as unknown as AgencyPageSummary;
  const all = new Map([
    ['home', agency('home', [route('1', ['metro']), route('2', ['east'])])],
    ['neighbour', agency('neighbour', [route('66', ['metro', 'east']), route('21', [])])],
    ['other', agency('other', [route('9', ['east'])])],
  ]);
  it('lists every agency with a route counted there, with only those routes', () => {
    const got = areaAgencySummaries({ slug: 'metro', agencies: ['home'] }, all);
    expect(got.map(a => [a.slug, a.routes.map(r => r.name), a.routeCount])).toEqual([['home', ['1'], 1], ['neighbour', ['66'], 1]]);
  });
  it('falls back to the area agency list for summaries without area tags', () => {
    const old = new Map([['home', agency('home', [route('1'), route('2')])]]);
    expect(areaAgencySummaries({ slug: 'metro', agencies: ['home'] }, old).map(a => a.routes.length)).toEqual([2]);
  });
});
