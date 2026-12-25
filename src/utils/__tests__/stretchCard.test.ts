import { describe, expect, it } from 'vitest';
import { routeListDisplayLimited, routeListNoRegularService } from '../../../shared/effectiveHeadway';
import { routeListDisplay } from '../../../shared/routeListDisplay';
import { selectedRouteFilterNotice } from '../../../shared/noticeCopy';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { agencyNamedRow, hasStretchRoles, routeContract, rowStretchReading, stretchRow, stretchRowFeatures, stretchRowsFromMeta, stretchSlotKey, variantOnlyRow, variantRowHeadway, hasRegularServiceInPeriod } from '../../../shared/stretchCard';

const f = (over: Record<string, unknown>) => ({ routeId: 'r', directionId: 0, tier: 'frequent', headway: 6, routeShortName: '1', routeLongName: null, ...over }) as unknown as ShapeProperties;

describe('stretchRowFeatures', () => {
  it('gives one row per direction for TTC 505: the main stretch, never the short turns', () => {
    const rows = stretchRowFeatures([
      f({ headsign: 'Broadview Ave', stretchRole: 'variant' }),
      f({ headsign: 'Broadview', stretchRole: 'main', stretchIndex: 0, stopOrder: ['a', 'b', 'c', 'd'] }),
      f({ headsign: 'Broadview Ave', stretchRole: 'variant' }),
    ], 'midday');
    expect(rows.map(r => r.headsign)).toEqual(['Broadview']);
  });
  it('lists the main stretch first and each tail in index order (TTC 507 direction 1)', () => {
    const rows = stretchRowFeatures([
      f({ headsign: 'Marine Parade', stretchRole: 'tail', stretchIndex: 1 }),
      f({ headsign: 'Kipling', stretchRole: 'main', stretchIndex: 0 }),
      f({ headsign: 'Long Branch', stretchRole: 'tail', stretchIndex: 0 }),
    ], 'midday');
    expect(rows.map(r => r.headsign)).toEqual(['Kipling', 'Long Branch', 'Marine Parade']);
  });
  it('picks the feature that draws the most stops when several share a role', () => {
    const rows = stretchRowFeatures([
      f({ headsign: 'short', stretchRole: 'tail', stretchIndex: 0, stopOrder: ['a', 'b'] }),
      f({ headsign: 'long', stretchRole: 'tail', stretchIndex: 0, stopOrder: ['a', 'b', 'c'] }),
    ], 'midday');
    expect(rows.map(r => r.headsign)).toEqual(['long']);
  });
  it('on a stops tie, picks the pattern that runs through the period (#1526, TTC 110 Long Branch at midday)', () => {
    const stops = Array.from({ length: 31 }, (_, i) => `s${i}`);
    const thirtieth = f({ headsign: 'Long Branch via Horner and 30th Street', stretchRole: 'tail', stretchIndex: 1, stopOrder: stops, headwayByPeriod: { midday: 30 }, periodCoverageHeadway: { midday: 302 } });
    const brownsLine = f({ headsign: 'Long Branch via Horner and Browns Line', stretchRole: 'tail', stretchIndex: 1, stopOrder: stops, headwayByPeriod: { midday: 30 }, periodCoverageHeadway: { midday: 30 } });
    for (const order of [[thirtieth, brownsLine], [brownsLine, thirtieth]]) {
      expect(stretchRowFeatures(order, 'midday').map(r => r.headsign)).toEqual(['Long Branch via Horner and Browns Line']);
    }
  });
  it('more stops still beats a shorter wait', () => {
    const rows = stretchRowFeatures([
      f({ headsign: 'long', stretchRole: 'tail', stretchIndex: 0, stopOrder: ['a', 'b', 'c'], periodCoverageHeadway: { midday: 200 } }),
      f({ headsign: 'short', stretchRole: 'tail', stretchIndex: 0, stopOrder: ['a', 'b'], periodCoverageHeadway: { midday: 20 } }),
    ], 'midday');
    expect(rows.map(r => r.headsign)).toEqual(['long']);
  });
  describe('a pattern with trips in the period gets the row (CIV-4732, accuracy first; CIV-4450 TransLink 321)', () => {
    const stops = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);
    const pair = (extra: Record<string, unknown> = {}) => [
      f({ headsign: 'Scott Rd', stretchRole: 'tail', stretchIndex: 0, stopOrder: stops(61), headwayByPeriod: { late: null, midday: 30 }, periodCoverageHeadway: { late: null, midday: 30 }, departuresByHour: { 12: 2 }, ...extra }),
      f({ headsign: 'Surrey Central', stretchRole: 'tail', stretchIndex: 0, stopOrder: stops(58), headwayByPeriod: { late: 26, midday: 10 }, periodCoverageHeadway: { late: 40, midday: 10 }, departuresByHour: { 12: 6, 23: 2 }, ...extra }),
    ];
    it('beats a longer pattern with no trips in the period (weekday late)', () => {
      const [scottRd, surreyCentral] = pair();
      for (const order of [[scottRd, surreyCentral], [surreyCentral, scottRd]]) {
        expect(stretchRowFeatures(order, 'late').map(r => r.headsign)).toEqual(['Surrey Central']);
        // Both run at midday: more stops still wins.
        expect(stretchRowFeatures(order, 'midday').map(r => r.headsign)).toEqual(['Scott Rd']);
      }
    });
    it('reads each pattern\'s own trips after the card puts the stretch\'s figures on it (readCardAtMapStop)', () => {
      // As the card sees them: both rows carry the stretch's late figure; only the own* fields tell them apart.
      const [scottRd, surreyCentral] = pair().map(p => ({ ...p, ownHeadwayByPeriod: p.headwayByPeriod, ownDeparturesByHour: p.departuresByHour, headwayByPeriod: { late: 31, midday: 10 }, departuresByHour: { 12: 6, 23: 2 }, periodCoverageHeadway: { late: null, midday: 10 } }) as typeof p);
      for (const order of [[scottRd, surreyCentral], [surreyCentral, scottRd]]) {
        expect(stretchRowFeatures(order, 'late').map(r => r.headsign)).toEqual(['Surrey Central']);
      }
    });
    it('counts a pattern with a few departures but no number as running, against one with none', () => {
      const few = f({ headsign: 'few', stretchRole: 'tail', stretchIndex: 0, stopOrder: stops(58), headwayByPeriod: { amPeak: null }, departuresByHour: { 6: 1, 8: 1 } });
      const none = f({ headsign: 'none', stretchRole: 'tail', stretchIndex: 0, stopOrder: stops(61), headwayByPeriod: { amPeak: null }, departuresByHour: { 12: 3 } });
      for (const order of [[few, none], [none, few]]) expect(stretchRowFeatures(order, 'amPeak').map(r => r.headsign)).toEqual(['few']);
    });
    it('a pattern that runs regularly beats a longer one with one or two trips (CIV-4797, Calgary MAX Purple weekday AM)', () => {
      const chestermere = f({ headsign: 'Chestermere', stretchRole: 'main', stretchIndex: 0, stopOrder: stops(26), headwayByPeriod: { amPeak: null }, periodCoverageHeadway: { amPeak: 126 }, departuresByHour: { 5: 1, 6: 1, 17: 1, 18: 1 } });
      const eastHills = f({ headsign: 'East Hills', stretchRole: 'main', stretchIndex: 0, stopOrder: stops(16), headwayByPeriod: { amPeak: 20 }, periodCoverageHeadway: { amPeak: 41 }, departuresByHour: { 6: 2, 7: 2, 8: 3 } });
      for (const order of [[chestermere, eastHills], [eastHills, chestermere]]) {
        expect(stretchRowFeatures(order, 'amPeak').map(r => r.headsign)).toEqual(['East Hills']);
      }
      // As the card sees them (readCardAtMapStop): the stretch's figures on both, own figures on own*.
      const mapped = [chestermere, eastHills].map(p => ({ ...p, ownHeadwayByPeriod: p.headwayByPeriod, ownDeparturesByHour: p.departuresByHour, headwayByPeriod: { amPeak: 20 }, departuresByHour: { 6: 3, 7: 3, 8: 3 } }) as typeof p);
      expect(stretchRowFeatures(mapped, 'amPeak').map(r => r.headsign)).toEqual(['East Hills']);
      // Three trips is a schedule (MIN_SCHEDULE_DEPARTURES): then more stops wins again, in the lists; the card's row goes to
      // the one with a number of its own and more trips (CIV-6844).
      const three = { ...chestermere, departuresByHour: { 6: 1, 7: 1, 8: 1 } } as typeof chestermere;
      expect(stretchRowFeatures([three, eastHills], 'amPeak', true).map(r => r.headsign)).toEqual(['Chestermere']);
      expect(stretchRowFeatures([three, eastHills], 'amPeak').map(r => r.headsign)).toEqual(['East Hills']);
    });
    it('a pattern with no service of its own then never beats the one running, though it carries the pooled number (#2056, TTC 87 weekday AM)', () => {
      const viaEastYork = f({ headsign: 'Main Street via East York Acres', stretchRole: 'main', stretchIndex: 0, stopOrder: stops(36), headwayByPeriod: { amPeak: 10 }, noOwnServiceByPeriod: ['amPeak'], departuresByHour: { 9: 3, 10: 6 } });
      const mainStreet = f({ headsign: 'Main Street', stretchRole: 'main', stretchIndex: 0, stopOrder: stops(33), headwayByPeriod: { amPeak: 10 }, departuresByHour: { 6: 5, 7: 6, 8: 6, 9: 3 } });
      for (const order of [[viaEastYork, mainStreet], [mainStreet, viaEastYork]]) {
        expect(stretchRowFeatures(order, 'amPeak').map(r => r.headsign)).toEqual(['Main Street']);
        // In a period both run, more stops wins, as before.
        const both = order.map(p => ({ ...p, noOwnServiceByPeriod: undefined }) as typeof p);
        expect(stretchRowFeatures(both, 'amPeak').map(r => r.headsign)).toEqual(['Main Street via East York Acres']);
        // Three of its own buses at one of its stops are a schedule, wherever its trips are counted (Victoria 61 to Grant & W Coast);
        // on the card, Main Street's own number and 17 trips still win (CIV-6844).
        const atStop = order.map(p => ({ ...p, stopOwnDepartures: { s0: { amPeak: 1 }, s1: { amPeak: 3 } } }) as unknown as typeof p);
        expect(stretchRowFeatures(atStop, 'amPeak', true).map(r => r.headsign)).toEqual(['Main Street via East York Acres']);
        expect(stretchRowFeatures(atStop, 'amPeak').map(r => r.headsign)).toEqual(['Main Street']);
      }
    });
    it('a destination with its own number and more trips beats a longer one that borrows its number (#2056, CIV-6844)', () => {
      const atStop = (n: number) => ({ s1: { amPeak: n } });
      const innovation = f({ headsign: 'Innovation', stretchRole: 'main', stretchIndex: 0, stopOrder: stops(40), headwayByPeriod: { amPeak: 16 }, noOwnServiceByPeriod: ['amPeak'], departuresByHour: { 6: 1, 7: 1, 8: 1 }, stopOwnDepartures: atStop(3) } as never);
      const carling = f({ headsign: 'Carling Campus', stretchRole: 'main', stretchIndex: 0, stopOrder: stops(30), headwayByPeriod: { amPeak: 16 }, departuresByHour: { 6: 3, 7: 3, 8: 3 } });
      const names = (rows: ReturnType<typeof f>[], forList?: boolean) => stretchRowFeatures(rows, 'amPeak', forList).map(r => r.headsign);
      for (const order of [[innovation, carling], [carling, innovation]]) {
        expect(names(order)).toEqual(['Carling Campus']);
        // 2 to 6 AM picks as before.
        const night = order.map(p => ({ ...p, headwayByPeriod: { overnight: 16 }, departuresByHour: p === carling ? { 2: 3, 3: 3, 4: 3 } : { 2: 1, 3: 1, 4: 1 }, ...(p === innovation ? { noOwnServiceByPeriod: ['overnight'], stopOwnDepartures: { s1: { overnight: 3 } } } : {}) }) as unknown as typeof p);
        expect(stretchRowFeatures(night, 'overnight').map(r => r.headsign)).toEqual(['Innovation']);
        // The route lists and the hide setting pick as before.
        expect(names(order, true)).toEqual(['Innovation']);
        // Two numbers of their own: more stops still wins.
        expect(names(order.map(p => ({ ...p, noOwnServiceByPeriod: undefined }) as typeof p))).toEqual(['Innovation']);
        // Fewer trips never takes the row (Victoria 61 to Grant & W Coast, against a 3-trip short run).
        expect(names(order.map(p => (p === carling ? { ...p, departuresByHour: { 7: 3 } } : { ...p, stopOwnDepartures: atStop(5) }) as typeof p))).toEqual(['Innovation']);
        expect(names(order.map(p => ({ ...p, originRowStays: true }) as typeof p))).toEqual(['Innovation']);
      }
    });
    it('2 to 6 AM picks as before: the number there is the night verdict (TTC 334 Sunday, OC Transpo 45 weekday; CIV-6837)', () => {
      const viaMountDennis = f({ headsign: 'Kennedy via Mount Dennis', stretchRole: 'tail', stretchIndex: 0, stopOrder: stops(87), headwayByPeriod: { overnight: 15 }, noOwnServiceByPeriod: ['overnight'], departuresByHour: { 6: 1 }, stopOwnDepartures: { s1: { overnight: 2 } } } as never);
      const kennedy = f({ headsign: 'Kennedy', stretchRole: 'tail', stretchIndex: 0, stopOrder: stops(83), headwayByPeriod: { overnight: 30 }, departuresByHour: { 5: 1, 26: 2, 27: 2 }, stopOwnDepartures: { s1: { overnight: 7 } } } as never);
      for (const order of [[viaMountDennis, kennedy], [kennedy, viaMountDennis]]) expect(stretchRowFeatures(order, 'overnight').map(r => r.headsign)).toEqual(['Kennedy via Mount Dennis']);
    });
    it('nor where the period is one the stretch starts in, which the pipeline does not mark (TTC 87 Sunday AM: its first bus is at 9:32)', () => {
      const viaEastYork = f({ headsign: 'Main Street via East York Acres', stretchRole: 'main', stretchIndex: 0, stopOrder: stops(34), headwayByPeriod: { amPeak: 12 }, noOwnServiceByPeriod: ['evening', 'late'], departuresByHour: { 9: 3, 10: 6 }, stopOwnDepartures: { s1: { midday: 6 } } } as never);
      const mainStreet = f({ headsign: 'Main Street', stretchRole: 'main', stretchIndex: 0, stopOrder: stops(33), headwayByPeriod: { amPeak: 11 }, departuresByHour: { 8: 5, 9: 3 }, stopOwnDepartures: { s1: { amPeak: 7 } } } as never);
      for (const order of [[viaEastYork, mainStreet], [mainStreet, viaEastYork]]) expect(stretchRowFeatures(order, 'amPeak').map(r => r.headsign)).toEqual(['Main Street']);
    });
    // Guard: rows an agency setting names keep the order Ryan approved (SFMTA 38 origin rows CIV-3964, GO Lakeshore West
    // end sections CIV-3802, converging origins CIV-3808, Brampton branch lines CIV-3777).
    for (const flag of ['originRowStays', 'originRowOwnTrips', 'stretchNamedRow', 'branchLinesUnderNoNumberTrunk']) {
      it(`leaves rows an agency setting names alone (${flag})`, () => {
        const [scottRd, surreyCentral] = pair({ [flag]: true });
        expect(agencyNamedRow(scottRd)).toBe(true);
        for (const order of [[scottRd, surreyCentral], [surreyCentral, scottRd]]) {
          expect(stretchRowFeatures(order, 'late').map(r => r.headsign)).toEqual(['Scott Rd']);
        }
      });
    }
  });
});

describe('hasStretchRoles', () => {
  it('is true only when every feature carries a role', () => {
    expect(hasStretchRoles([f({ stretchRole: 'main' }), f({ stretchRole: 'variant' })])).toBe(true);
    expect(hasStretchRoles([f({ stretchRole: 'main' }), f({})])).toBe(false);
    expect(hasStretchRoles([])).toBe(false);
  });
});

describe('routeContract', () => {
  const props = { routeFilterHeadwayByPeriod: { midday: 25, overnight: null }, routeRunsByPeriod: { midday: true, overnight: false }, stretchPeriodRange: { midday: [8, 25], overnight: null } };
  it('reads the filter value and the range for a period', () => {
    expect(routeContract([f(props)], 'midday')).toEqual({ filterValue: 25, runs: true, range: [8, 25] });
  });
  it('null means no regular cadence, never a number', () => {
    expect(routeContract([f(props)], 'overnight')).toEqual({ filterValue: null, runs: false, range: null });
  });
  it('is absent for All day and for data without the fields', () => {
    expect(routeContract([f(props)], 'all')).toBeUndefined();
    expect(routeContract([f({})], 'midday')).toBeUndefined();
  });
  it('treats a range whose ends match as one number', () => {
    expect(routeContract([f({ routeFilterHeadwayByPeriod: { midday: 15 }, stretchPeriodRange: { midday: [15, 15] } })], 'midday')!.range).toBeNull();
  });
});

describe('variant-only direction (TTC 134 southbound)', () => {
  const v = (stops: number, extra: object = {}) => ({ stretchRole: 'variant', stopOrder: Array(stops).fill('s'), directionFilterHeadwayByPeriod: { midday: 15 }, ...extra }) as never;
  it('uses one row, the variant with the most stops', () => {
    const a = v(28), b = v(32);
    expect(variantOnlyRow([a, b])).toBe(b);
  });
  it('is not used when the direction has a main or tail', () => {
    expect(variantOnlyRow([v(5), { stretchRole: 'main' } as never])).toBeUndefined();
  });
  it('reads the direction value, never the pattern', () => {
    expect(variantRowHeadway(v(5, { headwayByPeriod: { midday: 231 } }), 'midday')).toBe(15);
    expect(variantRowHeadway(v(5), 'all')).toBeUndefined();
  });
});

describe('no filter value for the period (YRT Viva overnight)', () => {
  // #1322: Overnight runs by the Night Service test (the row's night flags), not the stored 2-6 AM flag.
  const route = (runs: boolean) => [f({ stretchRole: 'main', routeFilterHeadwayByPeriod: { overnight: null }, routeRunsByPeriod: { overnight: true }, nightService60: runs, headwayByPeriod: { overnight: 13 }, tier: 'frequent' })];
  it('is neither a number nor limited, whether or not the route runs', () => {
    for (const runs of [true, false]) {
      expect(routeListDisplayLimited(route(runs), 'overnight')).toBe(false);
      expect(routeListDisplay(route(runs), 'overnight').headway).toBeNull();
    }
  });
  it('says Irregular only when the route runs', () => {
    expect(routeListNoRegularService(route(true), 'overnight')).toBe(true);
    expect(routeListNoRegularService(route(false), 'overnight')).toBe(false);
  });
  it('a first trip of the morning is not overnight service, whatever the stored 2-6 AM flag says (#1322, RTD A Line)', () => {
    const firstTrip = [f({ stretchRole: 'main', routeFilterHeadwayByPeriod: { overnight: null }, routeRunsByPeriod: { overnight: true }, nightService60: false, headwayByPeriod: { overnight: 30 }, tier: 'frequent' })];
    expect(routeContract(firstTrip, 'overnight')?.runs).toBe(false);
    expect(routeContract(firstTrip, 'evening')).toBeUndefined();
    const night = [f({ stretchRole: 'main', routeFilterHeadwayByPeriod: { overnight: 15 }, routeRunsByPeriod: { overnight: false }, nightService30: true, nightService60: true, tier: 'frequent' })];
    expect(routeContract(night, 'overnight')?.runs).toBe(true);
  });
});

describe('the outside-filter notice', () => {
  it('uses the real value, not a fixed 30', () => {
    expect(selectedRouteFilterNotice({ headway: 15, activeRange: '8 AM–3 PM', periodRange: '9 AM–3 PM' })).toContain('every 15 min');
    expect(selectedRouteFilterNotice({ headway: null, activeRange: '4–5 AM', periodRange: '2–6 AM' })).not.toContain('every');
  });
});

describe('list rows, All day (frequency focus step 7)', () => {
  const row = (dir: number, extra: Record<string, unknown>) => ({
    routeShortName: 'R', directionId: dir, day: 'Weekday', tier: '10', serviceClass: 'regular', headway: 8,
    headwayByPeriod: { midday: 8 }, headwayByPeriodSustained: { midday: true }, ...extra,
  }) as unknown as ShapeProperties;

  it('reads the route\'s all-day filter value, not a row\'s own headway', () => {
    const d = routeListDisplay([row(0, { routeAllDayHeadway: 20 }), row(1, { routeAllDayHeadway: 20 })], 'all');
    expect(d.headway).toBe(20);
    expect(d.limited).toBe(false);
  });

  it('no all-day value with a direction that does not run at midday (OC Transpo 226) is limited, with no number', () => {
    const d = routeListDisplay([row(0, { routeAllDayHeadway: 999999, routeHasLimitedDirection: true }), row(1, { routeAllDayHeadway: 999999, routeHasLimitedDirection: true })], 'all');
    expect(d.headway).toBeNull();
    expect(d.limited).toBe(true);
  });

  it('no all-day value otherwise shows no number and is not limited', () => {
    const d = routeListDisplay([row(0, { routeAllDayHeadway: 999999 })], 'all');
    expect(d.headway).toBeNull();
    expect(d.limited).toBe(false);
  });

  it('data without the field keeps today\'s rule', () => {
    expect(routeListDisplay([row(0, {}), row(1, {})], 'all').headway).toBe(8);
  });
});

describe('hasRegularServiceInPeriod (#750)', () => {
  // SF Muni 8AX outbound: per-pattern headwayByPeriod says evening 8, the filter says Irregular.
  const outbound = { directionId: 0, headwayByPeriod: { pmPeak: 8, evening: 8 }, directionFilterHeadwayByPeriod: { amPeak: null, midday: null, pmPeak: 8, evening: null }, routeFilterHeadwayByPeriod: { amPeak: 10, pmPeak: 8, evening: null } } as unknown as ShapeProperties;
  it('follows the direction filter the route card rows read', () => {
    expect(hasRegularServiceInPeriod(outbound, 'pmPeak')).toBe(true);
    expect(hasRegularServiceInPeriod(outbound, 'evening')).toBe(false);
    expect(hasRegularServiceInPeriod(outbound, 'amPeak')).toBe(false); // the route runs in the AM, this direction does not
    expect(hasRegularServiceInPeriod(outbound, 'all')).toBe(true);
  });
  it('keeps a direction with its own number when the route has no regular cadence (#954, SF Muni 8)', () => {
    // The route value is empty (the other direction has a long gap); this direction still runs steadily, and the
    // route card now shows its row, so the stop card agrees.
    const route8Outbound = { directionId: 0, directionFilterHeadwayByPeriod: { amPeak: 9 }, routeFilterHeadwayByPeriod: { amPeak: null }, stretchPeriodOneGap: { amPeak: false } } as unknown as ShapeProperties;
    expect(hasRegularServiceInPeriod(route8Outbound, 'amPeak')).toBe(true);
    // Data without the one-gap flag (before the rebuild) keeps the route's value first, as main does.
    const { stretchPeriodOneGap: _, ...unflagged } = route8Outbound as any;
    expect(hasRegularServiceInPeriod(unflagged as ShapeProperties, 'amPeak')).toBe(false);
    // The direction without a number still has none.
    const route8Inbound = { directionId: 1, directionFilterHeadwayByPeriod: { amPeak: null }, routeFilterHeadwayByPeriod: { amPeak: null } } as unknown as ShapeProperties;
    expect(hasRegularServiceInPeriod(route8Inbound, 'amPeak')).toBe(false);
  });
  it('a direction value that is one gap is no regular cadence (TTC 10 midday to Victoria Park)', () => {
    const oneGap = { directionId: 0, directionFilterHeadwayByPeriod: { midday: 315 }, routeFilterHeadwayByPeriod: { midday: 315 }, stretchPeriodOneGap: { midday: true } } as unknown as ShapeProperties;
    expect(hasRegularServiceInPeriod(oneGap, 'midday')).toBe(false);
  });
  it('falls back to the route filter, and to true for older data without filter fields', () => {
    const routeOnly = { routeFilterHeadwayByPeriod: { evening: null, midday: 12 } } as unknown as ShapeProperties;
    expect(hasRegularServiceInPeriod(routeOnly, 'evening')).toBe(false);
    expect(hasRegularServiceInPeriod(routeOnly, 'midday')).toBe(true);
    expect(hasRegularServiceInPeriod({ headwayByPeriod: { evening: 8 } } as unknown as ShapeProperties, 'evening')).toBe(true);
  });
});

describe('stretch rows from stretchMeta (CIV-321 S2)', () => {
  const f = {
    stretchMeta: {
      main: { stops: 12, refStop: 'm', trips: 40, period: { amPeak: 15, midday: 30 }, noRegular: [] },
      tails: [{ refStop: 't0', stops: 6, km: 3, trips: 6, period: { amPeak: 30, midday: null } }, { refStop: 't1', stops: 5, km: 2, trips: 2, period: { amPeak: null, midday: 183 }, noRegular: ['midday'] }],
    },
  } as unknown as ShapeProperties;
  it('gives one row per stretch with its own value', () => {
    expect(stretchRowsFromMeta(f, 'midday')).toEqual([
      { role: 'main', index: 0, refStop: 'm', value: 30, noRegular: false },
      { role: 'tail', index: 0, refStop: 't0', value: null, noRegular: false },
      // Two midday trains: the full-window wait (183) is the map's filter value, never "every 183" on a row.
      { role: 'tail', index: 1, refStop: 't1', value: null, noRegular: true },
    ]);
    expect(stretchRowsFromMeta(f, 'all')).toEqual([]);
  });
  it('is empty on older data', () => {
    expect(stretchRowsFromMeta({} as ShapeProperties, 'midday')).toEqual([]);
  });
});

describe('stretchRow (CIV-995 a): the shared selector for a row\'s period values', () => {
  const rows = (cadence: number) => ({ cadence: { midday: cadence }, longestGap: { midday: cadence + 4 }, consistent: ['midday'], hourly: { 12: cadence } });
  const meta = { main: { stops: 10, refStop: 'm', trips: 90, rows: rows(8) }, tails: [{ refStop: 't0', stops: 6, km: 2, trips: 30, rows: rows(20) }] };
  const own = { headwayByPeriod: { midday: 30 }, maxGapByPeriod: { midday: 315 }, headwayByPeriodSustained: { midday: false }, headwayByHour: { 12: 30 } };

  it('reads the stretch values for the row\'s slot (main, then a tail by index)', () => {
    expect(stretchRow(f({ ...own, stretchRole: 'main', stretchIndex: 0, stretchMeta: meta }), 'midday')).toEqual({ source: 'stretch', cadence: 8, longestGap: 12, consistent: true, hourly: { 12: 8 } });
    expect(stretchRow(f({ ...own, stretchRole: 'tail', stretchIndex: 0, stretchMeta: meta }), 'midday')).toMatchObject({ source: 'stretch', cadence: 20, longestGap: 24 });
    expect(stretchRow(f({ ...own, stretchRole: 'main', stretchMeta: meta }), 'amPeak')).toMatchObject({ source: 'stretch', cadence: null, longestGap: null, consistent: false });
  });

  it('falls back to the feature\'s own values on old data and for variants', () => {
    const oldMeta = { main: { stops: 10, refStop: 'm', trips: 90 }, tails: [] };
    const fallback = { source: 'feature', cadence: 30, longestGap: 315, consistent: false, hourly: { 12: 30 } };
    expect(stretchRow(f({ ...own, stretchRole: 'main', stretchMeta: oldMeta }), 'midday')).toEqual(fallback);
    expect(stretchRow(f({ ...own, stretchRole: 'variant', stretchMeta: meta }), 'midday')).toEqual(fallback);
    expect(stretchRow(f({ ...own }), 'midday')).toEqual(fallback);
    expect(stretchRow(f({ ...own, stretchMeta: meta, stretchRole: 'main' }), 'all')).toBeNull();
  });

  it('gives each row a stable slot ID', () => {
    expect(stretchSlotKey(f({ stretchRole: 'main', stretchIndex: 0 }))).toBe('main:0');
    expect(stretchSlotKey(f({ stretchRole: 'tail', stretchIndex: 2 }))).toBe('tail:2');
    expect(stretchSlotKey(f({ stretchRole: 'variant' }))).toBeNull();
  });
});

describe('rowStretchReading (CIV-995 b): when a row reads its stretch', () => {
  const rows = { cadence: { midday: 8 }, longestGap: { midday: 12 }, consistent: ['midday'], hourly: { 12: 8 } };
  const meta = (noRegular: string[] = []) => ({ main: { stops: 10, refStop: 'm', trips: 90, noRegular, rows }, tails: [] });
  const own = { stretchRowPeriods: ['midday', 'amPeak'] };
  it('reads the stretch where it runs through the period with a regular cadence', () => {
    expect(rowStretchReading(f({ ...own, stretchRole: 'main', stretchMeta: meta() }), 'midday')).toMatchObject({ source: 'stretch', cadence: 8 });
  });
  it('keeps the row\'s own trips where not every one of its trips runs the stretch (TTC 73 to Royal York)', () => {
    expect(rowStretchReading(f({ stretchRowPeriods: ['amPeak'], stretchRole: 'main', stretchMeta: meta() }), 'midday')).toBeNull();
    expect(rowStretchReading(f({ stretchRole: 'main', stretchMeta: meta() }), 'midday')).toBeNull();
  });
  it('keeps the row\'s own values where the stretch has no cadence, reads Irregular, or the row is limited', () => {
    expect(rowStretchReading(f({ stretchRole: 'main', stretchMeta: meta() }), 'amPeak')).toBeNull();
    expect(rowStretchReading(f({ stretchRole: 'main', stretchMeta: meta(['midday']) }), 'midday')).toBeNull();
    expect(rowStretchReading(f({ stretchRole: 'main', tier: 'span', stretchMeta: meta() }), 'midday')).toBeNull();
    expect(rowStretchReading(f({ stretchRole: 'variant', stretchMeta: meta() }), 'midday')).toBeNull();
    expect(rowStretchReading(f({ stretchRole: 'main', stretchMeta: meta() }), 'all')).toBeNull();
  });
});
