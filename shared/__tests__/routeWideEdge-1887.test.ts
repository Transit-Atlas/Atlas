import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodKey } from '../config';
import { routePartwayEdge, routeWideEdge, routeWideWords, routeWideWordsEdge } from '../partwayEdge';
import { periodEdgeText } from '../periodEdgeWords';
import { routeListDisplay, routeListFilterDisplay } from '../routeListDisplay';
import routes from './fixtures/route-wide-edge-1887.json';

/** #1887: a list's time is the route's, never one direction's while another runs on. Real rows from release-mxpsc8g8, and the shapes the count found. */
const rowsOf = (route: keyof typeof routes) => routes[route] as unknown as ShapeProperties[];
const words = (rows: ShapeProperties[], period: PeriodKey) => [routeListDisplay(rows, period).edgeText, routeListFilterDisplay(rows, period).edgeText].map(t => (t ?? '').replace(/\u00a0/g, ' '));
const hours = (from: number, to: number) => Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, 4]));
const dir = (directionId: number, edge: Record<string, number> | null, from: number, to: number, period = 'midday'): ShapeProperties => ({
  directionId, stretchRole: 'main', stretchMeta: { main: { period: { [period]: 90 }, departuresByHour: hours(from, to) } },
  ...(edge ? { stretchPeriodEdge: { [period]: { ...edge, stretch: 'main' } } } : {}),
}) as unknown as ShapeProperties;

describe("a route list's until or from time (#1887)", () => {
  it.each([['nyct-subway 6X Weekday', 'midday'], ['miway 16 Saturday', 'midday']] as const)('%s %s: one direction starts as the other ends, so no time', (route, period) => {
    expect(routePartwayEdge(rowsOf(route), period)).toBeUndefined();
    for (const text of words(rowsOf(route), period)) expect(text).not.toMatch(/until|from/);
  });

  it('CTA 26 weekday midday: the morning direction runs until the afternoon one starts, so no time', () => {
    expect(routeWideEdge([dir(0, { from: 843, every: 18 }, 14, 22), dir(1, { until: 855, every: 15 }, 6, 15)], 'midday', { from: 843, every: 18 })).toBeUndefined();
  });

  it('another direction running straight through leaves no time', () => {
    expect(routeWideEdge([dir(0, { until: 720, every: 15 }, 6, 12), dir(1, null, 6, 20)], 'midday', { until: 720, every: 15 })).toBeUndefined();
  });

  it('directions that end (or start) at different times give the later end and the earlier start', () => {
    expect(routeWideEdge([dir(0, { until: 720, every: 15 }, 6, 12), dir(1, { until: 780, every: 10 }, 6, 13)], 'midday', { until: 720, every: 15 })).toEqual({ until: 780, every: 15 });
    expect(routeWideEdge([dir(0, { from: 720, every: 15 }, 12, 20), dir(1, { from: 660, every: 10 }, 11, 20)], 'midday', { from: 720, every: 15 })).toEqual({ from: 660, every: 15 });
  });

  it("a time taken from the other direction's own first trip keeps that trip's worked-out mark (CIV-6523, SamTrans 260 weekday AM peak)", () => {
    const other = (est?: number[]) => {
      const p = dir(1, null, 6, 12, 'amPeak') as unknown as { stretchMeta: { main: { span?: unknown } }; directionFilterHeadwayByPeriod?: unknown };
      p.stretchMeta.main.span = { first: 396, last: 700, ...(est ? { est } : {}) };
      p.directionFilterHeadwayByPeriod = { amPeak: 30 };
      return p as unknown as ShapeProperties;
    };
    const edged = dir(0, { from: 422, every: 30 }, 7, 12, 'amPeak');
    expect(routeWideEdge([edged, other([396])], 'amPeak', { from: 422, every: 30 })).toEqual({ from: 396, every: 30, est: [396] });
    expect(routeWideEdge([edged, other([700])], 'amPeak', { from: 422, every: 30 })).toEqual({ from: 396, every: 30 });
    expect(routeWideEdge([edged, other()], 'amPeak', { from: 422, every: 30, est: [422] })).toEqual({ from: 396, every: 30 });
    // Words widened from a card row keep the mark too (SamTrans 296 Sunday AM peak).
    const said = periodEdgeText({ from: 422, every: 30 });
    const plain = (t?: string) => t?.replace(/\u00a0/g, ' ');
    expect(plain(routeWideWords([edged, other([396])], 'amPeak', said) ?? '')).toBe('every 30 min from 6:36 AM');
    expect(routeWideWordsEdge([edged, other([396])], 'amPeak', said)?.edge?.est).toEqual([396]);
  });

  it('Spokane 1 weekday Late keeps its time: both directions end', () => {
    expect(words(rowsOf('spokane 1 Weekday'), 'late')[0]).toBe('every 30 min until 12:58 AM');
  });

  it('leaves a time that says nothing false: a slow-down, a part of the route, a direction alone', () => {
    const through = [dir(0, { until: 720, every: 15 }, 6, 12), dir(1, null, 6, 20)];
    expect(routeWideEdge(through, 'midday', { until: 720, every: 15, then: 30 })).toEqual({ until: 720, every: 15, then: 30 });
    expect(routeWideEdge(through, 'midday', { until: 720, every: 15, partOfRoute: true })).toEqual({ until: 720, every: 15, partOfRoute: true });
    expect(routeWideEdge(through.slice(0, 1), 'midday', { until: 720, every: 15 })).toEqual({ until: 720, every: 15 });
  });
});
