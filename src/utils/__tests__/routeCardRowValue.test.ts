import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeCardRowValue } from '../../../shared/routeCardRowValue';
import { routeFilterColourHeadway } from '../../../shared/routeHeadwayFilter';
import { PERIOD_MINUTES } from '../../../shared/rules/periods';
import { PERIOD_COVERAGE_MAX_HEADWAY } from '../../../shared/periodEligibility';
import { buildSectionColourFeatures, tierOfHeadway } from '../sectionColours';
import type { ShapeProperties } from '../../hooks/useIntervalStats';

const ctx = { period: 'midday' as const, hoveredHour: null, stretchMode: false, noRegularService: false, maxHeadway: Infinity };

describe('routeCardRowValue (CIV-992)', () => {
  it('shows a steady row its own cadence, coloured by the filter value', () => {
    const d = { routeId: 'r', routeShortName: '1', routeLongName: '', directionId: 0, headsign: 'A', tier: '10', headway: 10, headwayByPeriod: { midday: 10 } } as unknown as ShapeProperties;
    const row = routeCardRowValue(d, ctx);
    expect(row.headway).toBe(10);
    expect(row.isLimited).toBe(false);
    expect(row.dimmed).toBe(false);
  });
  it('reads as the route does when the route has no regular cadence on All day', () => {
    const d = { routeId: 'r', routeShortName: '1', routeLongName: '', directionId: 0, headsign: 'A', tier: '10', headway: 10 } as unknown as ShapeProperties;
    const row = routeCardRowValue(d, { ...ctx, period: 'all', noRegularService: true });
    expect(row.rowNoRegular).toBe(true);
    expect(row.headway).toBeUndefined();
    expect(row.isLimited).toBe(true);
  });

  // #1142 (CIV-1018): TTC 320 southbound, weekday overnight: every 5 from 2:00 to 3:20, then every 15 or more.
  const uneven = (role: 'main' | 'tail', typical: number | null) => ({
    routeId: '320', routeShortName: '320', routeLongName: 'Yonge', directionId: 0, headsign: 'Queens Quay', tier: '10',
    headway: 7, headwayByPeriod: { overnight: 7 }, stretchRole: role, stretchIndex: 0,
    stretchPeriodHeadway: { overnight: 18 }, stretchPeriodTypical: { overnight: typical },
  }) as unknown as ShapeProperties;
  const overnight = { ...ctx, period: 'overnight' as const, stretchMode: true };

  it("reads an uneven period's main row as typical to worst, its number the worst wait", () => {
    const row = routeCardRowValue(uneven('main', 5), overnight);
    expect(row.headway).toBe(18);
    expect(row.headwayLabel).toBe('every 5–18 min');
  });
  it('leaves a steady period, a tail and the hovered hour as they were', () => {
    expect(routeCardRowValue(uneven('main', null), overnight).headwayLabel).toBeUndefined();
    expect(routeCardRowValue(uneven('tail', 5), overnight).headwayLabel).toBeUndefined();
    expect(routeCardRowValue(uneven('main', 5), { ...overnight, hoveredHour: 2 }).headwayLabel).toBeUndefined();
  });

  // #1267: Overnight reads the Night Service verdict. TTC 301 weekday: Night Service 30, while the row's own 2-6 AM trips
  // read every 71 across the lull before day service and an uneven 5-71.
  const ttc301 = (direction: number | null, lit = true) => ({
    ...uneven('main', 5), routeId: '301', routeShortName: '301', headsign: 'Long Branch', headwayByPeriod: { overnight: 71 },
    stretchPeriodHeadway: { overnight: 71 }, directionFilterHeadwayByPeriod: { overnight: direction }, nightService60: lit,
  }) as unknown as ShapeProperties;
  const contract = (filterValue: number | null) => ({ filterValue, runs: true, range: null });
  it('shows the route night value on an Overnight row, never its own 2-6 AM number, a range or part-period words', () => {
    const row = routeCardRowValue(ttc301(28), { ...overnight, contract: contract(30) });
    expect(row.headway).toBe(30);
    expect(row.headwayLabel).toBeUndefined();
    expect(row.edgeText).toBeUndefined();
    expect(row.rowNoRegular).toBe(false);
  });
  it('gives a row the Night view does not light no Overnight value (NYC subway S: the 42 St shuttle stops at night)', () => {
    const row = routeCardRowValue(ttc301(20, false), { ...overnight, contract: contract(20) });
    expect(row.headway).toBeUndefined();
    expect(row.rowNoRegular).toBe(true);
  });
  it('gives a direction that passes only on its night path no Overnight value, while the route keeps one (NYC subway 3)', () => {
    const row = routeCardRowValue(ttc301(null), { ...overnight, contract: contract(20) });
    expect(row.headway).toBeUndefined();
    expect(row.rowNoRegular).toBe(true);
  });

  // CIV-1143 (option B): OC Transpo 84 to Centrepointe, weekday PM: the last trip is at 5:05 PM. The row keeps its own words;
  // the shared-stretch range ("every 60–120 min") never replaces them.
  const oc84 = (edge: boolean) => ({
    routeId: '84', routeShortName: '84', routeLongName: '', directionId: 0, headsign: 'Centrepointe', tier: '60', headway: 60,
    headwayByPeriod: { pmPeak: 60 }, headsignMinStopHeadwayByPeriod: { pmPeak: 20 }, stretchRole: 'main', stretchIndex: 0,
    ...(edge ? { stretchPeriodEdge: { pmPeak: { until: 1025, every: 60 } } } : {}),
  }) as unknown as ShapeProperties;
  const pm = { ...ctx, period: 'pmPeak' as const, stretchMode: true };

  it('gives no shared-stretch range to a row with its own until / from / gap words (CIV-1143)', () => {
    const row = routeCardRowValue(oc84(true), pm);
    expect(row.edgeText).toBe('every 60 min until 5:05 PM');
    expect(row.trunkHeadway).toBeUndefined();
  });
  it('CIV-1251: no row reads the shared-stretch range, with or without such words', () => {
    expect(routeCardRowValue(oc84(false), pm).trunkHeadway).toBeUndefined();
  });

  // CIV-4318 (#2205, Ryan's pick 1): SFMTA 38 from V.A. Hospital, weekday evening: "every 24 min until 9:22 PM", its longest
  // wait 98 min. The dot took the line's every-15 colour; a row with until / from words whose longest wait is over an hour now
  // takes its colour from that wait. Its words stay.
  const sf38 = (wait: number) => ({
    ...oc84(false), routeId: '38', routeShortName: '38', headsign: 'Transit Center', tier: '15', headway: 15,
    headwayByPeriod: { pmPeak: wait }, headsignMinStopHeadwayByPeriod: { pmPeak: 15 },
    stretchPeriodEdge: { pmPeak: { until: 1282, every: 24 } },
  }) as unknown as ShapeProperties;

  it('CIV-4318: an until row whose longest wait is over an hour takes its colour from that wait', () => {
    const row = routeCardRowValue(sf38(98), pm);
    expect(row.edgeText).toBe('every 24 min until 9:22 PM');
    expect(row.headwayLabel).toBe('every 24 min until 9:22 PM');
    expect(row.headway).toBe(98);
    expect(row.colorHeadway).toBe(98);
  });
  // Ryan's own example (CIV-4318 rule, 2026-12-06): TTC 927D weekday midday, "every 10 min from 2:29 PM". The row's number is
  // its buses' spacing (10), the line's colour the top one; its longest wait is the period's start to 2:29 PM, so the dot takes
  // that wait's colour and the words stay.
  const ttc927d = () => ({
    ...oc84(false), routeId: '927', routeShortName: '927', headsign: '927D Highway 27 Express', tier: '10', headway: 10,
    headwayByPeriod: { midday: 10 }, headwayByPeriodSustained: { midday: true }, headsignMinStopHeadwayByPeriod: { midday: 10 },
    stretchPeriodEdge: { midday: { from: 869, every: 10 } },
  }) as unknown as ShapeProperties;
  const midday = { ...pm, period: 'midday' as const };

  it('CIV-4318: TTC 927D midday "every 10 min from 2:29 PM" takes its long wait\'s colour, words unchanged', () => {
    const row = routeCardRowValue(ttc927d(), midday);
    expect(row.edgeText).toBe('every 10 min from 2:29 PM');
    expect(row.headwayLabel).toBe('every 10 min from 2:29 PM');
    const wait = 869 - PERIOD_MINUTES.midday.start;
    expect(wait).toBeGreaterThan(PERIOD_COVERAGE_MAX_HEADWAY);
    expect(row.colorHeadway).toBe(wait);
    expect(tierOfHeadway(row.colorHeadway!)).toBe(tierOfHeadway(PERIOD_COVERAGE_MAX_HEADWAY + 1));
  });
  // OC Transpo 84 weekday PM peak, "every 60 min until 5:05 PM": no bus from 5:05 PM to the period's end, a wait over an hour,
  // so it takes that wait's colour too (the first build read the row's 60 and missed it).
  it('CIV-4318: an until row with no bus for over an hour before the period ends takes that wait\'s colour', () => {
    const row = routeCardRowValue(oc84(true), pm);
    expect(row.edgeText).toBe('every 60 min until 5:05 PM');
    expect(row.colorHeadway).toBe(PERIOD_MINUTES.pmPeak.end - 1025);
  });
  it('CIV-4318: an until row whose longest wait is an hour or less keeps the line colour', () => {
    const until = PERIOD_MINUTES.pmPeak.end - 50;
    const near = { ...oc84(false), headway: 20, tier: '20', headwayByPeriod: { pmPeak: 20 }, stretchPeriodEdge: { pmPeak: { until, every: 20 } } } as unknown as ShapeProperties;
    const row = routeCardRowValue(near, pm);
    expect(row.edgeText).toMatch(/^every 20 min until /);
    expect(row.colorHeadway).toBe(routeFilterColourHeadway(near, 'pmPeak'));
  });
});

// #962 (Ryan picked option 1): a main row with no value of its own falls back to its direction's filter value. exo MA weekday
// midday (09:05, then 14:06, then 18:18) is not steady, so that value is the worst wait, 301: the row reads no regular service.
// Steady slow service keeps its number.
describe('the direction fallback of an unsteady stretch (#962)', () => {
  const row = (filter: number, steady: boolean) => ({
    routeId: 'MA', routeShortName: 'MA', routeLongName: 'Mascouche', directionId: 0, headsign: 'Côte-de-Liesse', tier: 'limited',
    headwayByPeriod: { midday: null }, stretchRole: 'main', stretchIndex: 0,
    directionFilterHeadwayByPeriod: { midday: filter }, stretchPeriodHeadway: { midday: filter }, stretchPeriodSustained: { midday: steady },
  }) as unknown as ShapeProperties;
  const midday = { ...ctx, stretchMode: true };
  it('reads no regular service where the stretch is not steady (exo MA midday: never "every 301")', () => {
    const value = routeCardRowValue(row(301, false), midday);
    expect(value.headway).toBeUndefined();
    expect(value.rowNoRegular).toBe(true);
  });
  it('keeps a wait of an hour or less, uneven but frequent service (Lexington 5 to Wal Mart midday, "every 37")', () => {
    const value = routeCardRowValue(row(37, false), midday);
    expect(value.headway).toBe(37);
    expect(value.rowNoRegular).toBe(false);
    expect(routeCardRowValue(row(60, false), midday).headway).toBe(60);
    expect(routeCardRowValue(row(61, false), midday).rowNoRegular).toBe(true);
  });
  it('keeps a steady stretch its number (slow service every 120)', () => {
    const value = routeCardRowValue(row(120, true), midday);
    expect(value.headway).toBe(120);
    expect(value.rowNoRegular).toBe(false);
  });
});

// #1506: GO KI weekday midday, cut from the published release-mwgrzbgq route and sections files.
describe('row dot with section colours (#1506)', () => {
  const ki = JSON.parse(readFileSync(resolve(__dirname, 'fixtures', 'go-ki-weekday.json'), 'utf8')) as GeoJSON.FeatureCollection;
  const kitchener = ki.features.find(f => f.properties?.stopId == null && f.properties?.headsign === 'Kitchener GO')!.properties as ShapeProperties;
  const midday = { ...ctx, stretchMode: true };

  it('public keeps the filter colour; with section colours the dot is never better than the row\'s number', () => {
    // CIV-2232 (Ryan, 2026-11-24): three trips two hours apart are under 4 in the period, so the row has no number and no dot,
    // with or without section colours, and can never read better than it runs.
    const pub = routeCardRowValue(kitchener, midday);
    expect(pub.shownHeadway).toBeUndefined();
    expect(pub.isLimited).toBe(true);
    expect(routeCardRowValue(kitchener, { ...midday, sectionColours: true }).colorHeadway).toBeUndefined();
  });

  it('the map draws that stretch in the same (infrequent) colour as the dot', () => {
    const pieces = buildSectionColourFeatures({ go: ki }, 'Weekday', 'default', undefined, 'midday')
      .filter(f => f.properties.headsign === 'Kitchener GO');
    expect(pieces.map(f => f.properties.tier)).toEqual([tierOfHeadway(120)]);
  });

  it('a row reading its filter value or better keeps the filter colour', () => {
    const union = ki.features.find(f => f.properties?.stopId == null && f.properties?.headsign === 'Union Station GO')!.properties as ShapeProperties;
    expect(routeCardRowValue(union, { ...midday, sectionColours: true }).colorHeadway).toBe(30);
  });
});
