import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { headlineEdge, routePartwayEdge } from '../partwayEdge';
import { periodFigureText } from '../studioFigureText';
import { periodEdgeText } from '../periodEdgeWords';
import type { StudioRouteDay } from '../studioBeforeAfter';

// CIV-5966 (Ryan, 2026-12-15, picked 2: "2 and next") and CIV-5882 (picked 1: "1 and next", "it's not every 38 minutes"): where a
// route's figure is set only by service ending or starting partway (or a slow first wait), the headline words say what runs and
// when; the map's grade is untouched (the filter's own fields are never read or changed here).
const dir = (directionId: number, late: number, edge?: Record<string, unknown>, period = 'late'): ShapeProperties =>
  ({ directionId, stretchRole: 'main', stretchMeta: { main: { period: { [period]: late } } }, ...(edge ? { stretchPeriodEdge: { [period]: { stretch: 'main', ...edge } } } : {}) }) as unknown as ShapeProperties;

describe('routePartwayEdge (CIV-5966, CIV-5882)', () => {
  it('Spokane 1 weekday Late: every 30 until the later last bus, not Irregular', () => {
    const e = routePartwayEdge([dir(0, 66, { until: 1494, every: 30 }), dir(1, 62, { until: 1498, every: 30 })], 'late');
    expect(e).toEqual({ until: 1498, every: 30 });
    expect(periodEdgeText(e!)).toBe('every 30 min until 12:58 AM');
  });

  it('TTC 935 Saturday evening: the slower direction while it runs', () => {
    expect(routePartwayEdge([dir(1, 220, { until: 1160, every: 8 }, 'evening'), dir(0, 225, { until: 1155, every: 7 }, 'evening')], 'evening'))
      .toEqual({ until: 1160, every: 8 });
  });

  it('Spokane 25 weekday AM peak: a slow first wait reads from the first steady bus (CIV-5882)', () => {
    const e = routePartwayEdge([dir(0, 38, { from: 398, every: 15, before: 38 }, 'amPeak'), dir(1, 15, undefined, 'amPeak')], 'amPeak');
    expect(periodEdgeText(e!)).toBe('every 15 min from 6:38 AM');
  });

  it('leaves the rest alone: a slow-down after the end, no faster figure while running, a spacing past the last tier, All day', () => {
    expect(routePartwayEdge([dir(0, 66, { until: 1494, every: 30, then: 66 })], 'late')).toBeUndefined();
    expect(routePartwayEdge([dir(0, 30, { until: 1494, every: 30 })], 'late')).toBeUndefined();
    expect(routePartwayEdge([dir(0, 120, { until: 1494, every: 90 })], 'late')).toBeUndefined();
    expect(routePartwayEdge([dir(0, 66, { until: 1494, every: 30 }), dir(1, 75)], 'late')).toBeUndefined();
    expect(routePartwayEdge([dir(0, 66, { until: 1494, every: 30 })], 'all')).toBeUndefined();
    // TransLink 250 Saturday AM peak: every 16 from 7:08 AM one way, every 30 all along the other; "every 30 min from 7:08 AM" would be wrong.
    expect(routePartwayEdge([dir(0, 31, { from: 428, every: 16, before: 31 }, 'amPeak'), dir(1, 30, undefined, 'amPeak')], 'amPeak')).toBeUndefined();
  });

  it('Studio words a slow start as the headline does (CIV-5882)', () => {
    expect(headlineEdge({ from: 398, every: 15, before: 38 })).toEqual({ from: 398, every: 15 });
    const day = { headway: { amPeak: 38 }, trips: 0, first: null, last: null, runMinutes: [], edge: { amPeak: { from: 398, every: 15, before: 38 } } } as StudioRouteDay;
    expect(periodFigureText(day, 'amPeak')).toBe('every 15 min from 6:38 AM');
  });
});
