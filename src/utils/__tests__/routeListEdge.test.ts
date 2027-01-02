import { describe, expect, it } from 'vitest';
import { routeListDisplay } from '../../../shared/routeListDisplay';
import { routeCardRange } from '../../../shared/routeListRange';

// #1292: NYC B AM peak toward Bedford Park: the filter value is 72 (the Bronx end starts at 7:12), the card reads
// "every 9 min from 7:12 AM"; lists and agency pages now read the card's words, the filter value stays 72.
const dir = (directionId: number, value: number | null, edge?: object) => ({
  routeShortName: 'B', routeId: 'B', directionId, day: 'Weekday', stretchRole: 'main',
  directionFilterHeadwayByPeriod: { amPeak: value }, routeFilterHeadwayByPeriod: { amPeak: 72 },
  headwayByPeriod: { amPeak: 9 }, departuresByHour: { 7: 6, 8: 6 }, ...(edge ? { stretchPeriodEdge: { amPeak: edge } } : {}),
}) as any;

describe('route lists read the edge that sets the value (#1292)', () => {
  it('NYC B: "every 72" beside a grey map reads Irregular, not the card\'s "every 9 min from 7:12 AM" (CIV-2954, Ryan 2026-11-30, "1", the wider rule)', () => {
    const d = routeListDisplay([dir(0, 72, { from: 432, every: 9, stretch: 0 }), dir(1, 10)], 'amPeak');
    expect(d).toEqual({ headway: null, limited: false, noRegular: true });
  });
  it('legitimate: no edge on the direction that sets the value, no edge text', () => {
    expect(routeListDisplay([dir(0, 72), dir(1, 10, { from: 400, every: 8 })], 'amPeak').edgeText).toBeUndefined();
  });
  it('two directions setting the value with different edges: the list reads the slower one, as the card shows both (CIV-1300, CIV-7056)', () => {
    const ds = [dir(0, 72, { from: 432, every: 9 }), dir(1, 72, { until: 500, every: 10 })];
    expect(routeCardRange(ds, 'amPeak')?.words).toBe('every 10 min until 8:20 AM');
    // CIV-2954 (the wider rule): beside a grey map (72) the list reads Irregular; the card keeps its words.
    expect(routeListDisplay(ds, 'amPeak')).toEqual({ headway: null, limited: false, noRegular: true });
  });
});

describe('a time read on a tail says it is for part of the route (#1510, CIV-1609)', () => {
  const row = (edge: object, role = 'main') => ({
    routeShortName: '169', routeId: '169', directionId: 0, day: 'Weekday', stretchRole: role,
    directionFilterHeadwayByPeriod: { midday: 69 }, routeFilterHeadwayByPeriod: { midday: 69 },
    headwayByPeriod: { midday: 30 }, stretchPeriodEdge: { midday: edge },
  }) as any;
  it('TTC 169 midday: "until 1:51 PM" read on its 3.9 km tail', async () => {
    const { routeListFilterDisplay } = await import('../../../shared/routeListDisplay');
    const d = routeListFilterDisplay([row({ until: 831, every: 30, stretch: 1 })], 'midday');
    expect(d.edgeText).toBe('every 30 min until 1:51 PM on part of the route');
    expect(d.edge).toEqual({ until: 831, every: 30, partOfRoute: true });
  });
  it("legitimate: a time read on the main stretch keeps its plain words (Whitehorse 101's 7:16 AM start)", async () => {
    const { routeListFilterDisplay } = await import('../../../shared/routeListDisplay');
    const d = routeListFilterDisplay([row({ from: 436, every: 30, stretch: 'main' })], 'midday');
    expect(d.edgeText).toBe('every 30 min from 7:16 AM');
    expect(d.edge).toEqual({ from: 436, every: 30 });
  });
});
