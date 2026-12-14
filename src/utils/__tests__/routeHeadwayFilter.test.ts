import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { featurePassesHeadwayFilter, routeFilterHeadway, routePassesHeadwayFilter, routeFilterReading, readingPassesHeadwayFilter } from '../../../shared/routeHeadwayFilter';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { passesRouteFilter, type ShapeProperties } from '../../hooks/useIntervalStats';

const fixture = JSON.parse(readFileSync(path.join(__dirname, '../../../scripts/__fixtures__/headway-filter-routes.json'), 'utf8')) as {
  agencies: Record<string, Array<{ properties: Record<string, any> }>>;
};

function routeFeatures(agency: string, shortName: string, day = 'Weekday') {
  const features = JSON.parse(JSON.stringify(fixture.agencies[agency]));
  normalizeRouteFilterFeatures(features);
  return features
    .map((f: { properties: Record<string, any> }) => f.properties)
    .filter((p: Record<string, any>) => p.routeShortName === shortName && p.day === day);
}

const appPasses = (p: object, period: 'all' | 'overnight', maxHeadway: number) =>
  passesRouteFilter(p as ShapeProperties, 'test', { maxHeadway, agencies: new Set(['test', String((p as ShapeProperties).agencySlug ?? 'test')]), modes: new Set(), day: 'Weekday', period }, null);

describe('the one frequency-filter rule: worst direction decides', () => {
  // MiWay 3 Bloor, weekday overnight (release 2026-10-09). Toward Kipling: typical 25, busiest
  // stretch 16, worst direction 30. Toward City Centre: 30 / 30 / 30. The busiest-stretch 16 used
  // to make the app count it under "every 20 min or less" while the map hid it.
  const miway3 = () => routeFeatures('miway', '3');

  it('MiWay 3 overnight carries the real values this regression is about', () => {
    const [kipling, cityCentre] = ['Kipling Terminal', 'City Centre'].map(h => miway3().find((p: any) => p.headsign === h));
    expect(kipling.headwayByPeriod.overnight).toBe(25);
    expect(kipling.headsignMinStopHeadwayByPeriod.overnight).toBe(16);
    expect(kipling.worstDirectionHeadwayByPeriod.overnight).toBe(30);
    expect(cityCentre.headwayByPeriod.overnight).toBe(30);
    expect(cityCentre.headsignMinStopHeadwayByPeriod.overnight).toBe(30);
  });

  it('MiWay 3 overnight fails every-20 and every-25, passes every-30, in every surface', () => {
    const features = miway3();
    expect(features).toHaveLength(2);
    for (const p of features) {
      expect(routeFilterHeadway(p, 'overnight')).toBe(30);
      expect(featurePassesHeadwayFilter(p, 'overnight', 20)).toBe(false);
      expect(featurePassesHeadwayFilter(p, 'overnight', 25)).toBe(false);
      expect(featurePassesHeadwayFilter(p, 'overnight', 30)).toBe(true);
      expect(appPasses(p, 'overnight', 20)).toBe(false);
      expect(appPasses(p, 'overnight', 30)).toBe(true);
    }
    expect(routePassesHeadwayFilter(features, 'overnight', 'Weekday', 20)).toBe(false);
    expect(routePassesHeadwayFilter(features, 'overnight', 'Weekday', 25)).toBe(false);
    expect(routePassesHeadwayFilter(features, 'overnight', 'Weekday', 30)).toBe(true);
  });

  it('TransLink 99 AM peak: known case, still fails every-20 (#602)', () => {
    // Step 5a: still fails, now for the right-looking reason. The route reads its eastbound main
    // stretch at the middle stop (Commercial-Broadway, every 3 once it ramps up), which opens at
    // 6:23 with 16-19 minute gaps before 7:00: not steady, so it reads its full-window wait, 23.
    // The Boundary Loop extension no longer sets the value. Passing at 20 is the AM-ramp
    // steadiness question (D8), not trip selection.
    const features = routeFeatures('translink', '099');
    const ubc = features.find((p: any) => p.headsign === 'UBC Exchange');
    expect(routeFilterHeadway(ubc, 'amPeak')).toBe(23);
    expect(routePassesHeadwayFilter(features, 'amPeak', 'Weekday', 20)).toBe(false);
    expect(routePassesHeadwayFilter(features, 'amPeak', 'Weekday', 30)).toBe(true);
  });

  it('MiWay 3 Saturday overnight fails every-20: a whole direction is sparse', () => {
    const features = routeFeatures('miway', '3', 'Saturday');
    expect(features).toHaveLength(2);
    expect(routePassesHeadwayFilter(features, 'overnight', 'Saturday', 20)).toBe(false);
    expect(routePassesHeadwayFilter(features, 'overnight', 'Saturday', 60)).toBe(false);
    for (const p of features) expect(featurePassesHeadwayFilter(p, 'overnight', 20)).toBe(false);
  });

  it('TTC 100 AM peak: the occasional Don Valley via Linkwood trips do not sink the route', () => {
    // Step 5a: the route reads its main stretch, every 5 at the middle stop. The 100A Grenoble and
    // 100B Linkwood loops are each under the 5-stop tail test, so their trips count where they
    // serve; the Linkwood trips no longer slow the route (they used to read 9 on this row).
    const features = routeFeatures('ttc', '100');
    const donValley = features.find((p: any) => p.headsign === 'Don Valley');
    expect(routeFilterHeadway(donValley, 'amPeak')).toBe(5);
    expect(routePassesHeadwayFilter(features, 'amPeak', 'Weekday', 10)).toBe(true);
    expect(routePassesHeadwayFilter(features, 'amPeak', 'Weekday', 5)).toBe(true);
  });

  it('LA Metro 51 AM peak: the slower of its two regular branches decides (D1)', () => {
    // Step 5a, decided by the manager 2026-10-15: Avalon / Alondra (max 23) and Avalon / Redondo
    // Beach (max 26) are regular tails, so the route reads 24 and fails every 20 (shown "every 7-26").
    const features = routeFeatures('lacmta', '51');
    const avalon = features.find((p: any) => p.headsign === 'Avalon Station Layover');
    expect(routeFilterHeadway(avalon, 'amPeak')).toBe(24);
    expect(routePassesHeadwayFilter(features, 'amPeak', 'Weekday', 20)).toBe(false);
    expect(routePassesHeadwayFilter(features, 'amPeak', 'Weekday', 30)).toBe(true);
  });

  // #658: weekday coverage took the worst pattern per direction, so one rare variant failed the
  // whole route. Coverage now uses the same pool as the period headway.
  it('TTC 506/63/84/100 weekday: a rare variant no longer sets the route coverage', () => {
    // Live values before the fix (wdpch amPeak/midday): 506 136/345, 63 85/338, 84 62/322, 100 17/286.
    // Regenerated for step 5a (scripts/build/build-headway-filter-fixture.ts): newer feed, and step 2a's
    // coverage fallback. The filter now reads routeFilterHeadwayByPeriod; these legacy coverage
    // stamps still feed the cards until step 5b.
    const expected: Record<string, { amPeak: number; midday: number }> = {
      '506': { amPeak: 14, midday: 13 },
      '63': { amPeak: 16, midday: 13 },
      '84': { amPeak: 62, midday: 10 },
      '100': { amPeak: 15, midday: 12 },
    };
    for (const [route, coverage] of Object.entries(expected)) {
      const features = routeFeatures('ttc', route);
      expect(features.length).toBeGreaterThan(1);
      for (const p of features) expect(p.worstDirectionPeriodCoverageHeadway).toMatchObject(coverage);
      expect(routePassesHeadwayFilter(features, 'amPeak', 'Weekday', 20)).toBe(true);
      expect(routePassesHeadwayFilter(features, 'midday', 'Weekday', 20)).toBe(true);
    }
  });

  it('TTC 506 weekday: the worst direction still decides at midday', () => {
    // The regenerated feed no longer has the 7-trip High Park pattern (High Park is a regular
    // every-13 row now); the route reads its main stretch, every 10 at midday.
    const features = routeFeatures('ttc', '506');
    const highPark = features.find((p: any) => p.headsign === 'High Park');
    expect(routeFilterHeadway(highPark, 'midday')).toBe(10);
    expect(routePassesHeadwayFilter(features, 'midday', 'Weekday', 10)).toBe(true);
    expect(routePassesHeadwayFilter(features, 'midday', 'Weekday', 5)).toBe(false);
  });

  it('CTA 77 Belmont weekday midday: the unsteady Belmont & Central short turn does not sink the route', () => {
    // Westbound Cumberland every 10 (coverage 10); Belmont & Central (tier infrequent, not
    // steady at midday) left a 280-minute gap and used to fail the route at every threshold.
    const features = routeFeatures('cta', '77');
    const central = features.find((p: any) => p.headsign === 'Belmont & Central');
    expect(central.periodCoverageHeadway.midday).toBe(280);
    for (const p of features) expect(p.worstDirectionPeriodCoverageHeadway.midday).toBe(10);
    expect(routePassesHeadwayFilter(features, 'midday', 'Weekday', 10)).toBe(true);
    expect(routePassesHeadwayFilter(features, 'midday', 'Weekday', 5)).toBe(false);
  });

  it('never lets the busiest stop decide the all-day filter', () => {
    const p = { routeId: 'x', day: 'Weekday', headway: 25, minStopHeadway: 8 };
    expect(routeFilterHeadway(p, 'all')).toBe(25);
    expect(featurePassesHeadwayFilter(p, 'all', 10)).toBe(false);
    expect(featurePassesHeadwayFilter(p, 'all', 30)).toBe(true);
    const onlyBusiestStop = { routeId: 'y', day: 'Weekday', minStopHeadway: 8 };
    expect(featurePassesHeadwayFilter(onlyBusiestStop, 'all', 10)).toBe(false);
  });

  it('never lets a period busiest-stretch or headsign-trunk value decide a period filter', () => {
    const p = {
      routeId: 'z', day: 'Weekday', directionId: 0,
      headwayByPeriod: { midday: 12 },
      headwayByPeriodSustained: { midday: true },
      worstDirectionHeadwayByPeriod: { midday: 24 },
      minStopHeadwayByPeriod: { midday: 6 },
      headsignMinStopHeadwayByPeriod: { midday: 6 },
      periodCoverageHeadway: { midday: 26 },
      worstDirectionPeriodCoverageHeadway: { midday: 28 },
    };
    expect(routeFilterHeadway(p, 'midday')).toBe(24);
    expect(featurePassesHeadwayFilter(p, 'midday', 20)).toBe(false);
    expect(featurePassesHeadwayFilter(p, 'midday', 30)).toBe(true);
  });

  it('Frequency = All with a period still requires service in that period', () => {
    expect(featurePassesHeadwayFilter({ routeId: 'a', headwayByPeriod: { overnight: null } }, 'overnight', Infinity)).toBe(false);
    expect(featurePassesHeadwayFilter({ routeId: 'a', headwayByPeriod: { overnight: 40 }, nightService60: true }, 'overnight', Infinity)).toBe(true);
    // #1322: Overnight also needs the Night Service test, so a first morning trip at 3 AM is not overnight service.
    expect(featurePassesHeadwayFilter({ routeId: 'a', headwayByPeriod: { overnight: 40 }, nightService60: false }, 'overnight', Infinity)).toBe(false);
    expect(featurePassesHeadwayFilter({ routeId: 'a', headwayByPeriod: { late: 40 } }, 'late', Infinity)).toBe(true);
    expect(featurePassesHeadwayFilter({ routeId: 'a' }, 'all', Infinity)).toBe(true);
  });
});

describe('a rush-hour-only direction beside an all-day one (#720)', () => {
  const line = (p: Record<string, unknown>) => ({
    type: 'Feature' as const,
    geometry: { type: 'LineString' as const, coordinates: [[0, 0], [1, 1]] },
    properties: { agencySlug: 'x', routeId: '1', routeShortName: '1', day: 'Weekday', ...p },
  });
  const features = () => {
    const fc = [
      line({ directionId: 0, headsign: 'A', tier: '20', serviceClass: 'regular', headway: 20, headwayByPeriod: { amPeak: 20, midday: 20, pmPeak: 20, evening: 30, late: null, overnight: null } }),
      // Rush-hour-only, alone in its direction: every 10 at the peaks, nothing at midday.
      line({ directionId: 1, headsign: 'B', tier: '10', serviceClass: 'time-limited', headway: 10, headwayByPeriod: { amPeak: 10, midday: null, pmPeak: 10, evening: null, late: null, overnight: null } }),
    ];
    normalizeRouteFilterFeatures(fc as any);
    return fc.map(f => f.properties as any);
  };

  it('never makes the route read better than its all-day direction', () => {
    const props = features();
    expect(props.map(p => p.worstDirectionHeadway)).toEqual([20, 20]);
    expect(props[0].worstDirectionHeadwayByPeriod).toMatchObject({ amPeak: 20, pmPeak: 20 });
    expect(routePassesHeadwayFilter(props, 'all', 'Weekday', 15)).toBe(false);
    expect(routePassesHeadwayFilter(props, 'amPeak', 'Weekday', 10)).toBe(false);
    expect(routePassesHeadwayFilter(props, 'amPeak', 'Weekday', 20)).toBe(true);
  });
});

describe('#899: all-day thresholds and a direction with no midday service', () => {
  const line = (p: Record<string, unknown>) => ({
    type: 'Feature' as const,
    geometry: { type: 'LineString' as const, coordinates: [[0, 0], [1, 1]] },
    properties: { agencySlug: 'x', routeId: '1', routeShortName: '1', day: 'Weekday', ...p },
  });
  const allDay = { amPeak: 20, midday: 20, pmPeak: 20, evening: 30, late: null, overnight: null };
  const peak = { amPeak: 10, midday: null, pmPeak: 10, evening: null, late: null, overnight: null };
  const props = (other: Record<string, unknown>) => {
    const fc = [
      line({ directionId: 0, headsign: 'A', tier: '20', serviceClass: 'regular', headway: 20, headwayByPeriod: allDay, periodCoverageHeadway: allDay, directionMiddayWait: 20 }),
      line({ directionId: 1, headsign: 'B', headwayByPeriod: peak, periodCoverageHeadway: peak, directionMiddayWait: null, ...other }),
    ];
    normalizeRouteFilterFeatures(fc as any);
    return fc.map(f => f.properties as any);
  };

  for (const [label, other] of [
    ['rush-hour-only', { tier: '10', serviceClass: 'time-limited', headway: 10 }],
    ['one-off', { tier: 'span', serviceClass: 'irregular', headway: null }],
  ] as const) {
    it(`a ${label} direction fails every all-day threshold; period filters are unchanged`, () => {
      const p = props(other);
      for (const max of [10, 20, 30, 60, 120]) expect(routePassesHeadwayFilter(p, 'all', 'Weekday', max), `all ${max}`).toBe(false);
      // "All frequencies" applies no filter, and the line colour value is unchanged.
      expect(routePassesHeadwayFilter(p, 'all', 'Weekday', Infinity)).toBe(true);
      expect(routeFilterHeadway(p[0], 'all')).toBe(20);
      // Midday still fails on coverage; the AM peak passes where both directions run.
      expect(routePassesHeadwayFilter(p, 'midday', 'Weekday', 30)).toBe(false);
      expect(routePassesHeadwayFilter(p, 'amPeak', 'Weekday', 20)).toBe(true);
    });
  }

  it('an old tile without the flag behaves as before', () => {
    const p = props({ tier: '10', serviceClass: 'time-limited', headway: 10 }).map(x => ({ ...x, worstDirectionMiddayCap: undefined }));
    expect(featurePassesHeadwayFilter(p[0], 'all', 20)).toBe(true);
  });
});

describe('#899: a direction with some midday service but no steady midday pattern caps the route', () => {
  const line = (p: Record<string, unknown>) => ({
    type: 'Feature' as const,
    geometry: { type: 'LineString' as const, coordinates: [[0, 0], [1, 1]] },
    properties: { agencySlug: 'x', routeId: '7', routeShortName: '7', day: 'Weekday', ...p },
  });
  it('every 15 all day one way, rush-hour-heavy the other (midday wait 100): fails every 30, passes every 120', () => {
    const every15 = { amPeak: 15, midday: 15, pmPeak: 15, evening: 15, late: null, overnight: null };
    const fc = [
      line({ directionId: 0, headsign: 'A', tier: '15', serviceClass: 'regular', headway: 15, headwayByPeriod: every15, periodCoverageHeadway: every15, directionMiddayWait: 15 }),
      line({ directionId: 1, headsign: 'B', tier: '10', serviceClass: 'time-limited', headway: 10,
        headwayByPeriod: { amPeak: 10, midday: null, pmPeak: 10, evening: null, late: null, overnight: null },
        periodCoverageHeadway: { amPeak: 10, midday: 100, pmPeak: 10, evening: null, late: null, overnight: null }, directionMiddayWait: 100 }),
    ];
    normalizeRouteFilterFeatures(fc as any);
    const p = fc.map(f => f.properties as any);
    expect(p[0].worstDirectionMiddayCap).toBe(100);
    expect(routePassesHeadwayFilter(p, 'all', 'Weekday', 30)).toBe(false);
    expect(routePassesHeadwayFilter(p, 'all', 'Weekday', 90)).toBe(false);
    expect(routePassesHeadwayFilter(p, 'all', 'Weekday', 120)).toBe(true);
    // The colour value is unchanged.
    expect(routeFilterHeadway(p[0], 'all')).toBe(15);
  });
});


describe('CIV-238: a period fails a grade its first or last wait breaks (routeEdgeWaitFailByPeriod)', () => {
  // A route every 8 in the AM peak whose first bus comes 53 minutes in: the pipeline records grades 10-30 as broken
  // (bits 1+2+4+8 = 15). Its numbers stay; the filter fails it at 10-30 and passes it at 60.
  const row = (ewf?: Record<string, number>) => ({
    routeId: '121', day: 'Weekday', tier: '10',
    routeFilterHeadwayByPeriod: { amPeak: 8 }, routeRunsByPeriod: { amPeak: true }, headwayByPeriod: { amPeak: 8 },
    ...(ewf ? { routeEdgeWaitFailByPeriod: ewf } : {}),
  });

  it('fails the broken grades and keeps the others', () => {
    for (const n of [10, 15, 20, 30]) expect(featurePassesHeadwayFilter(row({ amPeak: 15 }), 'amPeak', n)).toBe(false);
    expect(featurePassesHeadwayFilter(row({ amPeak: 15 }), 'amPeak', 60)).toBe(true);
  });

  it('a route with no mask, or a mask for another period, passes as before', () => {
    expect(featurePassesHeadwayFilter(row(), 'amPeak', 10)).toBe(true);
    expect(featurePassesHeadwayFilter(row({ midday: 31 }), 'amPeak', 10)).toBe(true);
  });

  it('a 16-minute boundary wait breaks every 10 only (bit 1)', () => {
    expect(featurePassesHeadwayFilter(row({ amPeak: 1 }), 'amPeak', 10)).toBe(false);
    expect(featurePassesHeadwayFilter(row({ amPeak: 1 }), 'amPeak', 15)).toBe(true);
  });
});

describe('CIV-2014: a filter reading decides "every N or better" exactly as routePassesHeadwayFilter does', () => {
  const row = (amPeak: number, ewf?: number, extra: Record<string, unknown> = {}) => ({
    routeId: '121', day: 'Weekday', tier: '10',
    routeFilterHeadwayByPeriod: { amPeak }, routeRunsByPeriod: { amPeak: true }, headwayByPeriod: { amPeak },
    ...(ewf != null ? { routeEdgeWaitFailByPeriod: { amPeak: ewf } } : {}), ...extra,
  });
  const routes = [[row(8, 15)], [row(8)], [row(8, 1)], [row(12)], [row(25, 8)], [row(8, 15), row(12, undefined, { directionId: 1 })], [row(8, undefined, { day: 'Saturday' })]];

  it('agrees for every threshold, the public grades and any other number', () => {
    for (const features of routes) {
      const reading = routeFilterReading(features, 'amPeak', 'Weekday');
      for (const n of [5, 8, 9, 10, 12, 15, 20, 25, 30, 45, 60, 90]) {
        expect(readingPassesHeadwayFilter(reading, n), JSON.stringify({ features, n })).toBe(routePassesHeadwayFilter(features, 'amPeak', 'Weekday', n));
      }
    }
  });

  it('keeps the broken grades: every 8 with its first wait breaking 10-30 passes only 60', () => {
    expect(routeFilterReading([row(8, 15)], 'amPeak')).toEqual({ wait: 8, breaks: 15 });
    expect(routeFilterReading([row(8)], 'amPeak')).toEqual({ wait: 8, breaks: 0 });
  });
});
