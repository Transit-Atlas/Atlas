import { describe, expect, it } from 'vitest';
import { noNumberRowLabel } from '../../../shared/noticeCopy';
import { stopCardAgencies } from '../../../shared/stopCardAgencies';
import { buildStopRoutes, headlineStandIn, stopRouteBestHeadway, stopRouteDirectionGap, stopRouteLineHeadway, stopRowHeadway, stopRowRangeLow, type StopBranch } from '../../../shared/stopRoutes';
import ttc29json from './fixtures/ttc-29-weekday.json';
import ttc102json from './fixtures/ttc-102-weekday-dir1.json';
import bartYellowJson from './fixtures/bart-yellow-weekday.json';
import { noTripsInPeriod, stopRoutePeriodBit } from '../../../shared/stopRoutePeriods';

// Properties only (no geometry): the stop card reads none.
const ttc29 = ttc29json as unknown as GeoJSON.FeatureCollection;

// CIV-997 / CIV-918: the stop card never states a destination as more frequent than it is.
const branch = (atStop: number | null, own: number | null, extra: Partial<StopBranch> = {}): StopBranch => ({
  rKey: 'ttc::504',
  headsign: 'Broadview',
  directionId: 0,
  service: { value: atStop, byPeriod: { midday: atStop }, provenance: 'stop-specific' } as StopBranch['service'],
  rowHeadway: own,
  ...extra,
});

describe('stopRowHeadway: never overstate', () => {
  it("uses the branch's own value when the stop's pooled value is more frequent (504A and 504B at King and Bay)", () => {
    expect(stopRowHeadway(branch(5, 10), 'midday')).toBe(10);
  });

  it("uses the stop's value when the branch's route-wide value counts trips that don't reach this stop (503 to Victoria Park)", () => {
    expect(stopRowHeadway(branch(10, 6), 'midday')).toBe(10);
  });

  it("CIV-3928: a row whose stop value counts only its own destination shows it, even below its own figure (NJT 40 at 2240)", () => {
    expect(stopRowHeadway(branch(35, 37, { ownDestinationStop: true }), 'midday')).toBe(35);
    expect(stopRowHeadway(branch(35, 37), 'midday')).toBe(37);
    expect(stopRowHeadway(branch(null, 37, { ownDestinationStop: true }), 'midday')).toBe(37);
  });

  it('falls back to whichever value exists', () => {
    expect(stopRowHeadway(branch(12, null), 'midday')).toBe(12);
    expect(stopRowHeadway(branch(null, 15), 'midday')).toBe(15);
  });

  it('shows words, not a number, for a part-period row', () => {
    expect(stopRowHeadway(branch(5, 10, { periodText: 'every 12 min until 9:37 AM' }), 'midday')).toBeNull();
  });
});

describe('stopRowRangeLow (#1667)', () => {
  it('shows the range where the row reads the stop value (MBTA 16 at Columbia Rd @ Seaver St, PM peak: every 11–21)', () => {
    expect(stopRowRangeLow(branch(21, 15, { rangeLow: 11 }), 'midday')).toBe(11);
  });

  it("none where the row shows the branch's own value instead of the stop's", () => {
    expect(stopRowRangeLow(branch(21, 30, { rangeLow: 11 }), 'midday')).toBeNull();
  });

  it('none where the range rule would read it as one value, and none without a low end', () => {
    expect(stopRowRangeLow(branch(21, null, { rangeLow: 19 }), 'midday')).toBeNull();
    expect(stopRowRangeLow(branch(21, null), 'midday')).toBeNull();
  });
});

describe('headlineStandIn (CIV-1204)', () => {
  it("never stands a headline in where its window has no regular cadence (CAT 14 to Transfer Center: 315)", () => {
    expect(headlineStandIn({ headway: 315, headlineNoRegular: true })).toBeNull();
  });
  it('keeps the headline as the stand-in otherwise', () => {
    expect(headlineStandIn({ headway: 30 })).toBe(30);
    expect(headlineStandIn({ headway: null })).toBeNull();
  });
});

describe('stopRouteLineHeadway', () => {
  it("shows the stop's value on the route line only where it beats every destination row", () => {
    expect(stopRouteLineHeadway([branch(5, 10), branch(5, 10, { headsign: 'Distillery' })], 'midday')).toBe(5);
    expect(stopRouteLineHeadway([branch(5, 10), branch(5, 5, { headsign: 'Distillery' })], 'midday')).toBeNull();
  });
  // CIV-3745 (Ryan's CIV-3676 answer: a row that would go stays): a destination that gains words only at its measuring
  // stop still counts toward the route's line (OC Transpo 6 at Elgin / Queen kept its "every 14" line).
  it('keeps the line where a destination has words only from its measuring stop', () => {
    const words = { headsign: 'Greenboro', periodText: 'every 38 min, then every 17 min from 4:46 PM' };
    expect(stopRouteLineHeadway([branch(20, 20), branch(14, 17, words)], 'midday')).toBeNull();
    expect(stopRouteLineHeadway([branch(20, 20), branch(14, 17, { ...words, poolsWithWords: true })], 'midday')).toBe(14);
  });
  it('keeps it where every destination has words, one of them only from its measuring stop', () => {
    const billings = branch(20, 20, { headsign: 'Billings Bridge', periodText: 'every 20 min from 4:46 PM' });
    const greenboro = branch(14, 15, { headsign: 'Greenboro', periodText: 'every 38 min, then every 17 min from 4:46 PM', poolsWithWords: true });
    expect(stopRouteLineHeadway([billings, greenboro], 'midday')).toBe(14);
  });
  it('gives no number the direction\'s longest wait breaks, once its slowdown is left off (CIV-7588: NJ Transit 1 at 2178, a 34-minute wait)', () => {
    const rows = (sharedOffPace: number) => [branch(21, 48, { sharedOffPace }), branch(21, 60, { headsign: 'Exchange Place', sharedOffPace })];
    expect(stopRouteLineHeadway(rows(34), 'midday')).toBeNull();
    expect(stopRouteLineHeadway(rows(25), 'midday')).toBe(21);
    // A row's own slowdown left out: the direction's longest wait counts, never the row's (Metro Transit 68 at 18095).
    const own = (all: number) => [branch(21, 48, { paceLeftOut: [90, all] }), branch(21, 60, { headsign: 'Exchange Place' })];
    expect(stopRouteLineHeadway(own(34), 'midday')).toBeNull();
    expect(stopRouteLineHeadway(own(25), 'midday')).toBe(21);
  });
  it('keeps its number where every destination lost its own to longer waits, and the direction\'s buses run it (CIV-7588: LA Metro 81 at 4983)', () => {
    const lost = (all: number, numberLeftOut = 33) => branch(17, 0, { rowHeadway: null, ownTripsAtStop: true, paceLeftOut: [46, all], numberLeftOut });
    expect(stopRouteLineHeadway([lost(20), lost(20)], 'midday')).toBe(17);
    expect(stopRouteLineHeadway([lost(34), lost(34)], 'midday')).toBeNull();
    // Never where a destination's own number was as good: the line showed nothing then either.
    expect(stopRouteLineHeadway([lost(20), lost(20, 17)], 'midday')).toBeNull();
  });
});

// CIV-5163 (Atlas-Internal#1594): stop_now and route_now judge live gaps by the gap between any of the route's trips one way.
describe('stopRouteDirectionGap', () => {
  it("is the stop's own value where the card shows its rows alone, the line's where it has one", () => {
    // TTC 504 east at King & Spadina, PM peak: Distillery every 5, Broadview every 10, the stop every 5 (no line: not better).
    expect(stopRouteDirectionGap([branch(5, 10), branch(5, 5, { headsign: 'Distillery' })], 'midday')).toBe(5);
    expect(stopRouteDirectionGap([branch(5, 10), branch(5, 10, { headsign: 'Distillery' })], 'midday')).toBe(5);
    expect(stopRouteDirectionGap([branch(null, 10), branch(null, 5, { headsign: 'Distillery' })], 'midday')).toBeNull();
  });
  // Atlas-Internal#2089: 504 west at King & John, weekday evening, runs every 4 to 10; a gap there is judged against 4, not the branch row's 6.
  it("is the typical wait where the stop's figure is a range", () => {
    const king = [branch(10, 10, { rangeLow: 4 }), branch(10, 6, { headsign: 'Dundas West', rangeLow: 4 })];
    expect(stopRouteDirectionGap(king, 'midday')).toBe(4);
    expect(stopRouteDirectionGap([branch(10, 10, { rangeLow: 4 })], 'midday')).toBe(4);
  });
  it("is the row's own figure for one row, words included", () => {
    expect(stopRouteDirectionGap([branch(5, 10)], 'midday')).toBe(stopRowHeadway(branch(5, 10), 'midday'));
    expect(stopRouteDirectionGap([branch(10, 10, { periodText: 'Irregular' })], 'midday')).toBeNull();
  });
});

describe('stopRouteBestHeadway', () => {
  it("orders routes by the stop's best value", () => {
    expect(stopRouteBestHeadway([branch(12, 20), branch(8, 10)], 'midday')).toBe(8);
    expect(stopRouteBestHeadway([branch(null, 20)], 'midday')).toBeNull();
  });
});

// CIV-1080: TTC 29's two northbound patterns (from either Exhibition loop) both go to Wilson, each every 16. At the
// Wilson stop the bus comes every 8 (the GTFS: 45 midday departures, a median gap of 8), so the one "to Wilson" row says 8.
describe('buildStopRoutes: one destination served by two patterns (CIV-1080)', () => {
  const rows = (fc: GeoJSON.FeatureCollection, period: 'midday' | 'all') => buildStopRoutes({
    siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period,
  })[0].branches.filter(b => b.directionId === 1).map(b => [b.headsign, stopRowHeadway(b, period)]);

  it("reads the stop's own value when every trip of the direction there goes to that destination", () => {
    expect(rows(ttc29, 'midday')).toEqual([['Wilson', 8]]);
    expect(rows(ttc29, 'all')).toEqual([['Wilson', 8]]);
  });

  it('#1228: shows the part-period words only where the route card\'s row has them (rowTrips)', () => {
    const fc = structuredClone(ttc29);
    for (const f of fc.features.filter(x => x.properties?.directionId === 1)) {
      Object.assign(f.properties!, { stretchRole: 'main', stretchPeriodEdge: { midday: { from: 754, every: 8 } } });
      delete (f.properties!.directionFilterHeadwayByPeriod as Record<string, unknown> | undefined)?.midday;
    }
    const words = () => buildStopRoutes({
      siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period: 'midday',
    })[0]?.branches.filter(b => b.directionId === 1).map(b => b.periodText) ?? [];
    expect(words()).toEqual(['every 8 min from 12:34 PM']);
    // No trips of its own in the period: the card's row has no words, so neither does the stop card (TTC 100 to Pape, overnight).
    for (const f of fc.features.filter(x => x.properties?.directionId === 1)) f.properties!.noOwnServiceByPeriod = ['midday'];
    expect(words()).toEqual([]);
  });

  it('#1276: a tail covering the edge\'s stretch shows its words; a row that does not cover it shows none, as on the route card', () => {
    const fc = structuredClone(ttc29);
    const setCovers = (covers: ('main' | number)[]) => {
      for (const f of fc.features.filter(x => x.properties?.directionId === 1)) {
        Object.assign(f.properties!, { stretchRole: 'tail', stretchIndex: 0, stretchCovers: covers, stretchPeriodEdge: { midday: { from: 754, every: 8, stretch: 0 } } });
        delete (f.properties!.directionFilterHeadwayByPeriod as Record<string, unknown> | undefined)?.midday;
      }
    };
    const words = () => buildStopRoutes({
      siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period: 'midday',
    })[0]?.branches.filter(b => b.directionId === 1).map(b => b.periodText) ?? [];
    setCovers(['main', 0]);
    expect(words()).toEqual(['every 8 min from 12:34 PM']);
    setCovers(['main']);
    expect(words().filter(Boolean)).toEqual([]);
  });

  it('CIV-1251 row 8: a stop on the shared stretch carries the shared stretch\'s own time for its Shared stretch row', () => {
    const fc = structuredClone(ttc29);
    const north = fc.features.filter(x => x.properties?.directionId === 1);
    north.forEach((f, i) => Object.assign(f.properties!, {
      headsign: i === 0 ? 'Wilson' : 'Downsview', stretchRole: 'tail', stretchIndex: i, stretchCovers: ['main', i],
      stretchMeta: { main: { stops: 10, refStop: 'm', trips: 50, edge: { midday: { from: 754, every: 8 } } }, tails: [{ refStop: 'a', stops: 3, km: 1, trips: 20 }, { refStop: 'b', stops: 3, km: 1, trips: 20 }] },
    }));
    const routes = buildStopRoutes({
      siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period: 'midday',
    });
    const shared = routes[0]?.branches.filter(b => b.directionId === 1).map(b => b.sharedEdge);
    expect(shared?.length).toBeGreaterThan(0);
    shared?.forEach(edge => expect(edge).toEqual({ text: 'every 8 min from 12:34 PM', every: 8 }));
  });

  it('CIV-1251 review: the stop card shows the shared stretch time only where the route card does (not beside a main row)', () => {
    const fc = structuredClone(ttc29);
    const north = fc.features.filter(x => x.properties?.directionId === 1);
    north.forEach((f, i) => Object.assign(f.properties!, {
      headsign: i === 0 ? 'Wilson' : 'Downsview', stretchRole: i === 0 ? 'main' : 'tail', stretchIndex: i === 0 ? 0 : 0, stretchCovers: i === 0 ? ['main'] : ['main', 0],
      stretchMeta: { main: { stops: 10, refStop: 'm', trips: 50, edge: { midday: { from: 754, every: 8 } } }, tails: [{ refStop: 'a', stops: 3, km: 1, trips: 20 }] },
    }));
    const routes = buildStopRoutes({
      siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period: 'midday',
    });
    // A main row carries the shared stretch's time on the route card, so the stop card has no Shared stretch time.
    expect(routes[0]?.branches.filter(b => b.directionId === 1).some(b => b.sharedEdge)).toBe(false);
  });

  it('#1277: a branch that does not run through the period never reads the shared stretch\'s time (TTC 131 Sunday late, Old Finch)', () => {
    const fc = structuredClone(ttc29);
    for (const f of fc.features.filter(x => x.properties?.directionId === 1)) {
      Object.assign(f.properties!, {
        stretchRole: 'tail', stretchIndex: 0, stretchCovers: ['main', 0], departuresByHour: { 12: 4 },
        stretchMeta: { main: { stops: 10, refStop: 'm', trips: 50 }, tails: [{ refStop: 't', stops: 5, km: 2, trips: 20, notThrough: ['midday'] }] },
        stretchPeriodEdge: { midday: { from: 754, every: 8, stretch: 'main' } },
      });
      delete (f.properties!.directionFilterHeadwayByPeriod as Record<string, unknown> | undefined)?.midday;
    }
    const words = () => buildStopRoutes({
      siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period: 'midday',
    })[0]?.branches.filter(b => b.directionId === 1).map(b => b.periodText) ?? [];
    expect(words().filter(Boolean)).toEqual([]);
    // Its own branch's edge, with its own trips in the period: the words are its own.
    for (const f of fc.features.filter(x => x.properties?.directionId === 1)) f.properties!.stretchPeriodEdge = { midday: { from: 754, every: 8, stretch: 0 } };
    expect(words()).toEqual(['every 8 min from 12:34 PM']);
  });

  it('keeps each destination\'s own value when another destination shares the stop (never overstates)', () => {
    const fc = structuredClone(ttc29);
    const north = fc.features.filter(f => f.properties?.directionId === 1);
    north[0].properties!.headsign = 'Lawrence West';
    expect(rows(fc, 'midday').map(([, hw]) => hw)).toEqual([16, 16]);
  });
});

// CIV-4223: rtcsnv 110 Saturday PM: two patterns to one destination with the same value at the stop. The row read the short
// pattern's "2 trips from 6-7 PM" for a destination with 9 trips; it now reads the pattern with more trips in the period.
describe('buildStopRoutes: two patterns to one destination, the same value at the stop (CIV-4223)', () => {
  const pattern = (shapeId: string, atStop: number, departuresByHour: Record<number, number>) => ({
    type: 'Feature', geometry: null,
    properties: {
      routeId: '110', routeShortName: '110', shapeId, day: 'Saturday', directionId: 0, headsign: 'Downtown', tier: 'span',
      stopHeadways: { S1: atStop }, stopPeriodHeadways: { S1: { pmPeak: atStop } }, departuresByHour,
      departuresInDay: Object.values(departuresByHour).reduce((a, b) => a + b, 0),
    },
  });
  const short = { 18: 2 };
  const long = { 15: 2, 16: 2, 17: 2, 18: 1 };
  const row = (features: unknown[]) => {
    const branches = buildStopRoutes({
      siblingIdsByAgency: { x: new Set(['S1']) }, routesByAgency: { x: new Set(['110']) },
      layers: { x: { type: 'FeatureCollection', features } as unknown as GeoJSON.FeatureCollection }, day: 'Saturday', period: 'pmPeak',
    })[0]?.branches ?? [];
    expect(branches).toHaveLength(1);
    return { words: branches[0].tripsText, value: branches[0].service.value };
  };

  it('the row\'s words count the pattern with more trips, whichever comes first', () => {
    for (const features of [[pattern('a', 30, short), pattern('b', 30, long)], [pattern('b', 30, long), pattern('a', 30, short)]]) {
      const { words, value } = row(features);
      expect(value).toBe(30);
      expect(words).toMatch(/\b7 trips\b/);
    }
  });

  it('where the values differ, the lower value still wins, even with fewer trips', () => {
    for (const features of [[pattern('a', 20, short), pattern('b', 30, long)], [pattern('b', 30, long), pattern('a', 20, short)]]) {
      const { words, value } = row(features);
      expect(value).toBe(20);
      expect(words).toMatch(/\b2 trips\b/);
    }
  });
});

describe('buildStopRoutes: a stop\'s own route with no trips in the period is left off (Ryan, 2026-11-03; was CIV-1052)', () => {
  // MiWay 314 at stop 0814 (#1169): one 08:20 school trip on weekdays, none at midday.
  const miway314 = {
    type: 'Feature', geometry: null,
    properties: { routeId: '314', routeShortName: '314', routeLongName: 'Rick Hansen', day: 'Weekday', directionId: 0, headsign: 'School', tier: 'span' },
  };
  const layer = { type: 'FeatureCollection', features: [...ttc29.features, miway314] } as unknown as GeoJSON.FeatureCollection;
  const amPeakWeekday = 1;
  const build = (period: 'amPeak' | 'midday' | 'all', bits: Array<number | undefined>, routeIds = ['314']) => buildStopRoutes({
    siblingIdsByAgency: { ttc: new Set(['2108']) },
    routesByAgency: { ttc: new Set(routeIds) },
    routePeriodBitsByAgency: { ttc: new Map(routeIds.map(rid => [rid, bits])) },
    layers: { ttc: layer }, day: 'Weekday', period,
  });

  it('leaves it out where every stop point proves no trip in the period', () => {
    expect(build('midday', [amPeakWeekday])).toEqual([]);
  });

  it('leaves it out where the data has no field, or the period is All day', () => {
    expect(build('midday', [undefined])).toEqual([]);
    expect(build('midday', [0, undefined])).toEqual([]);
    expect(build('all', [0])).toEqual([]);
  });

  it('never lists a route that runs here as idle', () => {
    const rows = build('midday', [0], ['29']);
    expect(rows.map(r => r.shortName)).toEqual(['29']);
  });

  // CIV-3747 (DECISIONS 2026-11-27, CIV-3136: every card row with no number reads "Irregular"): a route with a trip here in the
  // period but no row and none of the route card's own words is listed with the no-number label, never left off.
  it('lists a route with a trip here in the period but no row as "Irregular"', () => {
    const rows = build('amPeak', [amPeakWeekday]);
    expect(rows.map(r => [r.shortName, r.branches.length, r.noNumber?.text])).toEqual([['314', 0, noNumberRowLabel({ nightView: false })]]);
  });

  // Guard (CIV-3747): a stop card never says "No routes stop here" (an empty route list) while one of its routes has trips at
  // the stop in the period, for every period and a spread of the stop's trip bits.
  it('guard: a route with trips here in the period always gives the card a row', () => {
    const periods = ['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'] as const;
    for (const period of periods) {
      for (const bit of [0, 1, 2, 4, 8, 16, 32, 63, 0x3f << 6, 0xfff << 6]) {
        for (const routeIds of [['314'], ['29'], ['29', '314']]) {
          const bits = new Map(routeIds.map(rid => [rid, [bit]]));
          const runs = routeIds.some(rid => noTripsInPeriod(bits.get(rid)!, 'Weekday', period) === false);
          const rows = buildStopRoutes({
            siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(routeIds) },
            routePeriodBitsByAgency: { ttc: bits }, layers: { ttc: layer }, day: 'Weekday', period,
          });
          if (runs) expect(rows.length, `${period} bits ${bit} routes ${routeIds}`).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('buildStopRoutes: a stop\'s own route with trips here but no number in the period (#1278)', () => {
  // TTC 110 on Sunday, AM peak (published 2026-11-01): first trip 7:52, a direction value in the period, but the route
  // reads as not running (no filter value), so it had no stop row and the stop card left it out.
  const ttc110 = (directionId: number, headsign: string) => ({
    type: 'Feature', geometry: null,
    properties: {
      routeId: '110', routeShortName: '110', routeLongName: 'Islington South', day: 'Sunday', directionId, headsign, tier: '30',
      headwayByPeriod: { amPeak: 15, midday: 30 },
      routeFilterHeadwayByPeriod: { amPeak: null, midday: 30 }, routeRunsByPeriod: { amPeak: false, midday: true },
      departuresByHour: { 7: 1, 8: 2, 9: 2, 10: 2 }, headwayByHour: { 7: 15, 8: 30, 9: 30, 10: 30 }, maxGapByHour: { 7: 30, 8: 30, 9: 30, 10: 30 },
    },
  });
  const layer = { type: 'FeatureCollection', features: [ttc110(0, 'Kipling and Lake Shore'), ttc110(1, 'Islington')] } as unknown as GeoJSON.FeatureCollection;
  const sundayAm = stopRoutePeriodBit('Sunday', 'amPeak');
  const build = (bits: Array<number | undefined>) => buildStopRoutes({
    siblingIdsByAgency: { ttc: new Set(['2713']) },
    routesByAgency: { ttc: new Set(['110']) },
    routePeriodBitsByAgency: { ttc: new Map([['110', bits]]) },
    layers: { ttc: layer }, day: 'Sunday', period: 'amPeak',
  });
  const plain = (text: string | undefined) => text?.replaceAll('\u2060', '').replace(/[\u00a0\u202f]/g, ' ');

  it('lists the route with the route card\'s own words for the period', () => {
    const rows = build([sundayAm]);
    expect(rows.map(r => [r.shortName, r.branches.length])).toEqual([['110', 0]]);
    // CIV-3421: the trips counted inside the hours, Ryan's "2 trips from 7-9".
    expect(plain(rows[0].noNumber?.text)).toBe('3 trips from 7–9 AM');
  });

  it('leaves it out where the stop has no trip in the period, or the data has no field', () => {
    expect(build([undefined])).toEqual([]);
    expect(build([0])).toEqual([]);
  });
});

// #962: the stop card drops a destination row where the route card's row reads its unsteady direction's worst wait as no
// regular service, and keeps one where the stretch is steady.
describe('buildStopRoutes: the direction fallback of an unsteady stretch (#962)', () => {
  const rows = (steady: boolean) => {
    const fc = structuredClone(ttc29);
    for (const f of fc.features.filter(x => x.properties?.directionId === 1)) {
      Object.assign(f.properties!, {
        stretchRole: 'main', headwayByPeriod: { ...f.properties!.headwayByPeriod, midday: null },
        directionFilterHeadwayByPeriod: { midday: 95 }, stretchPeriodSustained: { midday: steady },
      });
    }
    return buildStopRoutes({
      siblingIdsByAgency: { ttc: new Set(['2108']) }, routesByAgency: { ttc: new Set(['29']) }, layers: { ttc: fc }, day: 'Weekday', period: 'midday',
    })[0]?.branches.filter(b => b.directionId === 1).map(b => b.headsign) ?? [];
  };
  it('lists no row for an unsteady stretch', () => expect(rows(false)).toEqual([]));
  it('keeps the row for a steady one', () => expect(rows(true)).toEqual(['Wilson']));
});

describe('stopCardAgencies (CIV-1310)', () => {
  const miway = { slug: 'miway', name: 'MiWay (Mississauga)', officialName: 'MiWay', nameQualifier: 'Mississauga' };
  it("names the listed routes' agencies, once each", () => {
    expect(stopCardAgencies([{ agencyName: 'TTC' }, { agencyName: 'GO' }, { agencyName: 'TTC' }], 'ttc::1', [])).toEqual(['TTC', 'GO']);
  });
  it("names the stop's own agency where no route runs in the period (MiWay 0814 at midday)", () => {
    expect(stopCardAgencies([], 'miway::0814', [miway])).toHaveLength(1);
    expect(stopCardAgencies([], 'nope::1', [miway])).toEqual([]);
    expect(stopCardAgencies([], null, [miway])).toEqual([]);
  });
});

// #1904: TTC 102 weekday, toward Steeles at Markham Rd at Lawrence Ave East (stops 5568/5569). The "Sheppard" pattern
// (the direction's main row, 12 trips a day, none at midday) read "every 7": every trip passing the stop under its name.
// It has no row at midday now; the Shared stretch row carries the pooled 7, and the real destinations keep theirs.
describe('buildStopRoutes: a main row whose own trips do not run in the period (#1904)', () => {
  const ttc102 = ttc102json as unknown as GeoJSON.FeatureCollection;
  const at = (period: 'midday' | 'late') => buildStopRoutes({
    siblingIdsByAgency: { ttc: new Set(['5568', '5569']) }, routesByAgency: { ttc: new Set(['102']) },
    layers: { ttc: ttc102 }, day: 'Weekday', period,
  })[0].branches;
  it('drops the Sheppard row at midday and keeps the shared number for the Shared stretch row', () => {
    const rows = at('midday');
    expect(rows.map(b => b.headsign)).not.toContain('Sheppard');
    expect(rows.map(b => b.headsign)).toEqual(expect.arrayContaining(['Steeles', 'Centennial College', 'Major Mackenzie']));
    expect(stopRouteLineHeadway(rows, 'midday')).toBe(7);
  });
  it('keeps the Sheppard row where its own trips run (late)', () => {
    expect(at('late').map(b => b.headsign)).toContain('Sheppard');
  });  // CIV-3128 (#1914): a row whose own trips stop or start inside the period says when, as its route card row does.
  it('Steeles via Dynamic Dr reads "until 10:20 AM" at midday, not a bare every 12, and Steeles its "from 10:31 AM"', () => {
    const rows = at('midday');
    const dynamic = rows.find(b => b.headsign === 'Steeles via Dynamic Dr')!;
    expect(dynamic.periodText).toMatch(/^every 12 min until 10:20\sAM$/);
    expect(stopRowHeadway(dynamic, 'midday')).toBeNull();
    expect(rows.find(b => b.headsign === 'Steeles')!.periodText).toMatch(/^every 14 min from 10:31\sAM$/);
  });
});

// CIV-3734 (#2076, Ryan picked "1"): a station's card is the same whichever platform was clicked. BART Yellow at SFIA,
// weekday evening: Y10-2 has Antioch every 15, Y10-1 every 20; from either platform the card reads the station's rows,
// with "Shared stretch every 15 min" above the Antioch and Pittsburg/Bay Point rows.
describe('buildStopRoutes: the same station card from every platform (CIV-3734)', () => {
  const yellow = bartYellowJson as unknown as GeoJSON.FeatureCollection;
  const card = (clickedFirst: string[]) => buildStopRoutes({
    siblingIdsByAgency: { bart: new Set(clickedFirst) },
    routesByAgency: { bart: new Set(['2']) },
    layers: { bart: yellow },
    day: 'Weekday',
    period: 'evening',
  });

  it('gives the same rows from Y10-1 and Y10-2', () => {
    expect(card(['Y10-1', 'Y10-2'])).toEqual(card(['Y10-2', 'Y10-1']));
  });

  it('keeps the Shared stretch row (every 15) the Y10-2 card showed', () => {
    const southbound = card(['Y10-1', 'Y10-2'])[0].branches.filter(b => b.directionId === 0);
    expect(southbound.length).toBeGreaterThan(1);
    expect(stopRouteLineHeadway(southbound, 'evening')).toBe(15);
  });
});

describe('a station whose trains change platform during the day (CIV-7668)', () => {
  // WMATA Blue to Foggy Bottom at Rosslyn on a Saturday: track 2 by day, track 1 in the evening. The features carry the published values.
  const blue = {
    type: 'Feature', geometry: null, properties: {
      routeId: 'BLUE', routeShortName: 'B', routeLongName: 'BLUE', routeType: 1, agencySlug: 'wmata', day: 'Saturday', directionId: 0, headsign: 'Foggy Bottom-GWU',
      stopOrder: ['PF_C05_1', 'PF_C05_2', 'STN_C04'], headway: 20, headwayByPeriod: { midday: 20, evening: 20 }, departuresByHour: { 10: 3, 11: 3, 12: 3, 20: 3, 21: 3 },
      stopHeadways: { PF_C05_1: 20, PF_C05_2: 20 },
      stopPeriodHeadways: { PF_C05_1: { evening: 20 }, PF_C05_2: { midday: 20 } },
      stopPeriodCoverageHeadways: { PF_C05_1: { midday: null, evening: 20 }, PF_C05_2: { midday: 20, evening: null } },
      stopOwnDepartures: { PF_C05_1: { evening: 12 }, PF_C05_2: { midday: 18 } },
      stopOwnPeriodHeadways: { PF_C05_1: { evening: 20 }, PF_C05_2: { midday: 20 } },
    },
  };
  const figures = (ids: string[], period: 'midday' | 'evening', feature: unknown = blue) => buildStopRoutes({
    siblingIdsByAgency: { wmata: new Set(ids) }, routesByAgency: { wmata: new Set(['BLUE']) },
    layers: { wmata: { type: 'FeatureCollection', features: [feature] } as unknown as GeoJSON.FeatureCollection }, day: 'Saturday', period,
  }).flatMap(r => r.branches.map(b => [b.headsign, stopRowHeadway(b, period)]));

  it('reads the platform the trains use in the period, never the idle one', () => {
    expect(figures(['PF_C05_1', 'PF_C05_2'], 'midday')).toEqual([['Foggy Bottom-GWU', 20]]);
    expect(figures(['PF_C05_1', 'PF_C05_2'], 'evening')).toEqual([['Foggy Bottom-GWU', 20]]);
  });

  it("with equal waits, reads the platform more of the row's trains leave from (Valley Metro B at Baseline/Central Ave: 10 and 2)", () => {
    const both = structuredClone(blue) as unknown as { properties: Record<string, unknown> };
    both.properties.stopPeriodHeadways = { PF_C05_1: { evening: 20 }, PF_C05_2: { evening: 20 } };
    both.properties.stopPeriodCoverageHeadways = both.properties.stopPeriodHeadways;
    both.properties.stopOwnDepartures = { PF_C05_1: { evening: 2 }, PF_C05_2: { evening: 10 } };
    both.properties.stopOwnPeriodHeadways = { PF_C05_2: { evening: 20 } };
    expect(figures(['PF_C05_1', 'PF_C05_2'], 'evening', both)).toEqual([['Foggy Bottom-GWU', 20]]);
  });

  it('keeps the emptier platform with equal waits where the busier one has a wait of over an hour (Walla Walla 300, weekday evening)', () => {
    const both = structuredClone(blue) as unknown as { properties: Record<string, any> };
    both.properties.stopPeriodHeadways = { PF_C05_1: { evening: 20 }, PF_C05_2: { evening: 20 } };
    both.properties.stopPeriodCoverageHeadways = { PF_C05_1: { evening: 20 }, PF_C05_2: { evening: 150 } };
    both.properties.stopOwnDepartures = { PF_C05_1: { evening: 2 }, PF_C05_2: { evening: 10 } };
    both.properties.stopOwnPeriodHeadways = { PF_C05_2: { evening: 20 } };
    const [row] = buildStopRoutes({
      siblingIdsByAgency: { wmata: new Set(['PF_C05_1', 'PF_C05_2']) }, routesByAgency: { wmata: new Set(['BLUE']) },
      layers: { wmata: { type: 'FeatureCollection', features: [both] } as unknown as GeoJSON.FeatureCollection }, day: 'Saturday', period: 'evening',
    }).flatMap(r => r.branches);
    // The 2 trips at the emptier platform have no number, and the row says so in its own words, not "Irregular" for a number.
    expect([stopRowHeadway(row, 'evening'), row.periodText]).toEqual([null, undefined]);
  });

  it('reads "Irregular" for a line brought in from another platform whose longest wait there is over an hour (CTA Purple at Wilson)', () => {
    const purple = structuredClone(blue) as unknown as { properties: Record<string, any> };
    purple.properties.stopPeriodCoverageHeadways.PF_C05_1.evening = 197;
    const read = (stopId: string, ownIds: string[], feature: unknown = purple) => buildStopRoutes({
      siblingIdsByAgency: { wmata: new Set(['PF_C05_1', 'PF_C05_2']) }, routesByAgency: { wmata: new Set(['BLUE']) },
      layers: { wmata: { type: 'FeatureCollection', features: [feature] } as unknown as GeoJSON.FeatureCollection }, day: 'Saturday', period: 'evening',
      clicked: { slug: 'wmata', stopId, ownIds: new Set(ownIds) },
    }).flatMap(r => r.branches.map(b => [stopRowHeadway(b, 'evening'), b.periodText]));
    expect(read('PF_C05_2', ['PF_C05_2'])).toEqual([[null, 'Irregular']]);
    // The clicked platform's own line, and one that keeps its pace, stay as they are.
    expect(read('PF_C05_1', ['PF_C05_1'])).toEqual([[20, undefined]]);
    expect(read('PF_C05_2', ['PF_C05_2'], blue)).toEqual([[20, undefined]]);
  });

  it("reads \"Irregular\" on the clicked platform too, where its line is there only since the idle platform isn't read (CTA Purple at Wilson 30386, weekday evening)", () => {
    // Published values: the last of the trains here leaves at 7:43 PM, and none stop at 30385 in the evening.
    const purple = {
      type: 'Feature', geometry: null, properties: {
        routeId: 'P', routeShortName: '', routeLongName: 'Purple Line', routeType: 1, agencySlug: 'cta', day: 'Weekday', directionId: 1, headsign: 'Linden',
        stopOrder: ['30385', '30386', '30203'], headway: 10, headwayByPeriod: { evening: 10 }, stopHeadways: { 30385: 10, 30386: 10 },
        stopPeriodHeadways: { 30385: { amPeak: 8, midday: 10, pmPeak: 10 }, 30386: { amPeak: 9, midday: 10, pmPeak: 10, evening: 12 } },
        stopPeriodCoverageHeadways: { 30385: { evening: null }, 30386: { evening: 197 } },
      },
    };
    const platforms = ['30105', '30106', '30385', '30386'];
    const rows = buildStopRoutes({
      siblingIdsByAgency: { cta: new Set(platforms) }, routesByAgency: { cta: new Set(['P']) },
      layers: { cta: { type: 'FeatureCollection', features: [purple] } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period: 'evening',
      clicked: { slug: 'cta', stopId: '30386', ownIds: new Set(platforms) },
    }).flatMap(r => r.branches.map(b => [b.headsign, stopRowHeadway(b, 'evening'), b.periodText]));
    expect(rows).toEqual([['Linden', null, 'Irregular']]);
  });

  it('counts 2 trips for RTD GS at Downtown Boulder Station, weekday AM peak, as before (6:52 and 8:21 AM; the 8:21 is saved at two gates)', () => {
    const gs = {
      type: 'Feature', geometry: null, properties: {
        routeId: 'GS', routeShortName: 'GS', routeLongName: '', routeType: 3, agencySlug: 'rtd-denver', day: 'Weekday', directionId: 1, headsign: 'Federal Center Station',
        stopOrder: ['33700', '26100', '99999'], headway: 315, headwayByPeriod: {}, departuresByHour: { 8: 1, 9: 1, 17: 1, 18: 1 }, stopHeadways: { 26100: 315, 33700: 315 },
        stopOwnDepartures: { 26100: { amPeak: 1, pmPeak: 2 }, 33700: { amPeak: 2, pmPeak: 2 } }, stopLoneDepartures: { 18977: [501] },
        stopPeriodCoverageHeadways: { 26100: { amPeak: 128, pmPeak: 98 }, 33700: { amPeak: 89, pmPeak: 98 } },
      },
    };
    const gates = ['10097', '18977', '26100', '33700'];
    const words = buildStopRoutes({
      siblingIdsByAgency: { 'rtd-denver': new Set(gates) }, routesByAgency: { 'rtd-denver': new Set(['GS']) },
      layers: { 'rtd-denver': { type: 'FeatureCollection', features: [gs] } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period: 'amPeak',
    }).flatMap(r => r.branches.map(b => b.tripsText));
    expect(words).toHaveLength(1);
    expect(words[0]).toMatch(/^2 trips /);
  });

  it('leaves the line off a platform read alone while it is idle', () => {
    expect(figures(['PF_C05_1'], 'midday')).toEqual([]);
  });
});
