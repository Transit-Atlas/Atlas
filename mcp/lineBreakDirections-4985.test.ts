// CIV-4985 (Atlas-Internal #1540): route_frequency gave the West Coast Express a line-wide break of 8:40 AM–4:19 PM, though
// westbound runs only in the morning and eastbound only in the afternoon: neither direction has a break. A whole-line break
// is given only where every direction breaks at that time.
import { describe, expect, it } from 'vitest';
import { serviceSpan } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';

const span = (first: number, last: number) => ({ first, last });
const westbound = { routeId: 'WCE', directionId: 1, departuresByHour: { '6': 2, '7': 2, '8': 1 }, departureSpan: span(380, 520), tripStartFirst: 330, tripStartLast: 460 };
const eastbound = { routeId: 'WCE', directionId: 0, departuresByHour: { '16': 2, '17': 2, '18': 1 }, departureSpan: span(979, 1100), tripStartFirst: 950, tripStartLast: 1080 };
const route = (rows: object[]) => ({ key: 'WCE', name: 'WCE', rows }) as unknown as RouteRows;

describe('a whole-line break only where every direction breaks (CIV-4985)', () => {
  it('gives the West Coast Express no line-wide break: each direction runs in one part of the day', () => {
    expect(serviceSpan(route([westbound, eastbound]))!.breaks).toEqual([]);
  });

  it('keeps a midday break both directions have', () => {
    const am = (d: number) => ({ routeId: 'X', directionId: d, departuresByHour: { '7': 2, '8': 2 }, departureSpan: span(420, 520), tripStartFirst: 420, tripStartLast: 520 });
    const pm = (d: number) => ({ routeId: 'X', directionId: d, departuresByHour: { '16': 2, '17': 2 }, departureSpan: span(960, 1060), tripStartFirst: 960, tripStartLast: 1060 });
    expect(serviceSpan(route([am(0), pm(0), am(1), pm(1)]))!.breaks).toHaveLength(1);
  });

  it('drops a break only one direction has', () => {
    const allDay = { routeId: 'X', directionId: 1, departuresByHour: Object.fromEntries([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map(h => [String(h), 2])), departureSpan: span(360, 1060), tripStartFirst: 360, tripStartLast: 1060 };
    const am = { routeId: 'X', directionId: 0, departuresByHour: { '7': 2, '8': 2 }, departureSpan: span(420, 520), tripStartFirst: 420, tripStartLast: 520 };
    const pm = { routeId: 'X', directionId: 0, departuresByHour: { '16': 2, '17': 2 }, departureSpan: span(960, 1060), tripStartFirst: 960, tripStartLast: 1060 };
    expect(serviceSpan(route([am, pm, allDay]))!.breaks).toEqual([]);
  });
});
