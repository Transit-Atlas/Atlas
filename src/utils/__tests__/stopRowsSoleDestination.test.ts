import { describe, expect, it } from 'vitest';
import { buildStopRoutes, stopPeriodFigure, stopRouteLineHeadway, stopRowHeadway } from '../../../shared/stopRoutes';
import ttc29json from './fixtures/ttc-29-weekday.json';
import ripta20json from './fixtures/ripta-20-weekday-dir0.json';

// #2109 / CIV-3852: a stop's only destination in a direction reads the departures that go to it. RIPTA 20 at Elmwood & Reservoir
// read every 30/40/45 on its one listed destination while the stop's trips ran every 15/20/15.
const ttc29 = ttc29json as unknown as GeoJSON.FeatureCollection;

const read = (fc: GeoJSON.FeatureCollection) => {
  const [route] = buildStopRoutes({
    siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period: 'midday',
  });
  return { rows: route.branches.filter(b => b.directionId === 1).map(b => [b.headsign, stopRowHeadway(b, 'midday')]), line: stopRouteLineHeadway(route.branches, 'midday') };
};

// One pattern whose own value (16) counts fewer trips than stop there (8).
const onePattern = () => {
  const fc = structuredClone(ttc29);
  const dir1 = fc.features.filter(f => f.properties?.directionId === 1);
  fc.features = fc.features.filter(f => f.properties?.directionId !== 1 || f === dir1[0]);
  Object.assign(dir1[0].properties!, { headwayByPeriod: { ...dir1[0].properties!.headwayByPeriod, midday: 16 }, directionFilterHeadwayByPeriod: { ...dir1[0].properties!.directionFilterHeadwayByPeriod, midday: 16 } });
  return fc;
};

describe('a sole destination row reads the departures that go to it, where the data carries them (CIV-3852)', () => {
  // CIV-3852: where the data says which departures go to the row's destination, short turns that end before it are out of the row.
  it('reads the departures that go to its destination, not every trip at the stop, where the data carries them (a short turn is out)', () => {
    const fc = onePattern();
    const f = fc.features.find(x => x.properties?.directionId === 1)!;
    f.properties!.stopPeriodDeparturesToward = { '2108': { midday: 12 } };
    expect(read(fc).rows).toEqual([['Wilson', 12]]);
  });

  it('reads the row\'s own figure with older data that has no such field', () => {
    expect(read(onePattern()).rows).toEqual([['Wilson', 16]]);
  });
});

// CIV-3852: RIPTA 20 at Elmwood & Reservoir (stop 12400), weekday, release-mxlfarou: two patterns share the one destination
// "Kennedy Plaza via Elmwood Ave". The merged row read one pattern's own buses there (every 30/40/30) while every trip there
// runs to that destination (every 15/20/15).
describe('a row merged from several patterns reads all its destination\'s buses at the stop (CIV-3852)', () => {
  const ripta20 = ripta20json as unknown as GeoJSON.FeatureCollection;
  for (const period of ['amPeak', 'midday', 'pmPeak'] as const) it(`${period}: the one row reads every bus there (15/20/15), not one pattern's (30/40/30)`, () => {
    const [route] = buildStopRoutes({
      siblingIdsByAgency: { ripta: new Set(['12400']) }, routesByAgency: { ripta: new Set(['20']) }, layers: { ripta: ripta20 }, day: 'Weekday', period,
    });
    const rows = route.branches.filter(b => b.directionId === 0);
    expect(rows.map(b => b.headsign)).toEqual(['Kennedy Plaza via Elmwood Ave']);
    expect(stopRowHeadway(rows[0], period)).toBe(stopPeriodFigure(rows[0], period));
    expect(stopRowHeadway(rows[0], period)).toBe({ amPeak: 15, midday: 20, pmPeak: 15 }[period]);
    // The route's own line shows only where it beats every row; the one row now says it all.
    expect(stopRouteLineHeadway(route.branches, period)).toBeNull();
  });
});
