import { describe, expect, it } from 'vitest';
import { buildStopRoutes, stopPeriodFigure, stopRouteLineHeadway, stopRowHeadway } from '../../../shared/stopRoutes';
import ttc29json from './fixtures/ttc-29-weekday.json';
import ripta20json from './fixtures/ripta-20-weekday-dir0.json';
import nfta2json from './fixtures/nfta-2-weekday-dir0.json';
import severalOriginsJson from './fixtures/several-origins-stop-rows.json';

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

// CIV-6526: two or more patterns to one destination, where one has no number of its own: its row was left out unseen, so the card read
// one pattern's few trips. Checked against each feed (dry run 50925094744). NFTA's fixture is the held "from" rows data (CIV-6526).
describe('a destination\'s row counts every pattern whose buses stop there (CIV-6526)', () => {
  const several = severalOriginsJson as unknown as Record<string, GeoJSON.FeatureCollection>;
  const cases = [
    { name: 'GO 25 toward Square One, University at Weber, Saturday AM peak: 7:05, 8:00 and 9:00 (was 2 trips)', slug: 'go', route: '11260127-25', stop: '02874', day: 'Saturday', period: 'amPeak', dir: 0, headsign: 'Square One', every: 58, fc: several['go-25'] },
    { name: 'GO 68 toward Allandale Waterfront, Holland St at Colborne, weekday AM peak: 6:53, 7:52 and 9:00 (was 2 trips)', slug: 'go', route: '11260127-68', stop: '01514', day: 'Weekday', period: 'amPeak', dir: 0, headsign: 'Allandale Waterfront GO', every: 64, fc: several['go-68'] },
    { name: 'MBTA Newburyport/Rockport toward North Station, Chelsea, weekday AM peak: 6 trains from 6:08 to 8:53 (was every 66)', slug: 'mbta', route: 'CR-Newburyport', stop: 'ER-0042-02', day: 'Weekday', period: 'amPeak', dir: 1, headsign: 'North Station', every: 34, fc: several['mbta-CR-Newburyport'] },
    { name: 'NFTA 2 toward Downtown, Clinton at Krakow, weekday evening: 7:14, 8:14, 9:00 and 10:00 (was 2 trips)', slug: 'nfta', route: '2', stop: '10000', day: 'Weekday', period: 'evening', dir: 0, headsign: 'Downtown', every: 60, fc: nfta2json as unknown as GeoJSON.FeatureCollection },
  ] as const;
  it.each(cases)('$name', ({ slug, route, stop, day, period, dir, headsign, every, fc }) => {
    const [card] = buildStopRoutes({
      siblingIdsByAgency: { [slug]: new Set([stop]) }, routesByAgency: { [slug]: new Set([route]) }, layers: { [slug]: fc }, day, period,
    });
    expect(card.branches.filter(b => b.directionId === dir).map(b => [b.headsign, stopRowHeadway(b, period)])).toEqual([[headsign, every]]);
  });
});
