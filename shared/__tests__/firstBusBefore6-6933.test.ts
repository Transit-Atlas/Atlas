import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { routePartwayEdge, routeWideEdge } from '../partwayEdge';
import { routeListDisplay } from '../routeListDisplay';
import routes from './fixtures/lost-time-6933.json';

// CIV-6933: a direction whose first bus leaves before 6 AM runs all morning; it was read as starting the next morning, so a list took the
// other direction's late start for the whole route.
const dir = (directionId: number, every: number, first: number, hours: number[], edge?: { from: number; every: number }) => ({
  directionId, stretchRole: 'main', directionFilterHeadwayByPeriod: { amPeak: every },
  stretchMeta: { main: { period: { amPeak: every }, span: { first, last: 1400 }, departuresByHour: Object.fromEntries(hours.map(h => [h, 4])) } },
  ...(edge ? { stretchPeriodEdge: { amPeak: { stretch: 'main', ...edge } } } : {}),
}) as unknown as ShapeProperties;
const late = { from: 440, every: 15 };

describe('the other direction\'s first bus before 6 AM (CIV-6933)', () => {
  const rows = (first: number) => [dir(0, 80, 440, [7, 8], late), dir(1, 15, first, [6, 7, 8])];
  it('a direction running since 5:59 AM runs before the time, so the route has none', () => {
    expect(routeWideEdge(rows(359), 'amPeak', late)).toBeUndefined();
    expect(routePartwayEdge(rows(359), 'amPeak')).toBeUndefined();
  });
  it('reads the same as one running since 6:01 AM', () => {
    expect(routeWideEdge(rows(361), 'amPeak', late)).toBeUndefined();
  });
  it('a direction that starts with the first keeps the time', () => {
    expect(routeWideEdge([dir(0, 80, 440, [7, 8], late), dir(1, 15, 438, [7, 8])], 'amPeak', late)).toBeDefined();
  });
});

// CIV-6246's fallback: a list row whose words lose their time reads its figure as the map grades it.
describe('a list row that loses its time', () => {
  const list = (route: keyof typeof routes, period: 'amPeak' | 'midday') => routeListDisplay(routes[route] as unknown as ShapeProperties[], period);
  it('reads Irregular where the map\'s figure is past the last tier and slower: GO 16 weekday midday, 65 and the map 146', () => {
    expect(list('go 16 Weekday', 'midday')).toEqual({ headway: null, limited: false, noRegular: true });
  });
  it('keeps its number where the map\'s figure is the same: TransLink 099 Saturday AM peak', () => {
    const row = list('translink 099 Saturday', 'amPeak');
    expect(row.headway).toBe(11);
    expect(row.edgeText).toBeUndefined();
  });
});
