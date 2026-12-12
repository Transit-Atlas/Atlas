import { describe, it, expect } from 'vitest';
import { ROUTE_LINE_WIDTH_STOPS, OVERVIEW_ROUTE_WIDTH_BY_ZOOM, ROUTE_LINE_WIDTH_BY_ZOOM, ROUTE_LINE_OPACITY_BY_ZOOM, OVERVIEW_ROUTE_OPACITY_BY_ZOOM } from '../routeStyle';
import { focusAgenciesInView } from '../useFocusAgencyInView';
import { ROUTE_DETAIL_MIN_ZOOM } from '../useOverviewHandoff';

describe('route line width (CIV-4919)', () => {
  it('a line keeps its width through the overview-to-detail swap', () => {
    const overviewStops = OVERVIEW_ROUTE_WIDTH_BY_ZOOM.slice(3);
    expect(overviewStops.at(-2)).toBe(ROUTE_DETAIL_MIN_ZOOM);
    expect(ROUTE_LINE_WIDTH_STOPS[0]).toBe(ROUTE_DETAIL_MIN_ZOOM);
    expect(overviewStops.at(-1)).toBe(ROUTE_LINE_WIDTH_STOPS[1]);
  });

  it('pins the detailed widths from zoom 11 up, unchanged by today\'s merges (Ryan: "theyre too thin")', () => {
    expect(ROUTE_LINE_WIDTH_STOPS.slice(2)).toEqual([11, 2, 14, 2.5, 17, 3.5]);
  });
});


/** A linear zoom interpolation's value at z (clamped at both ends, as MapLibre does). */
function at(expr: readonly unknown[], z: number): number {
  const stops = expr.slice(3) as number[];
  if (z <= stops[0]) return stops[1];
  for (let i = 2; i < stops.length; i += 2) {
    if (z <= stops[i]) { const [z0, v0, z1, v1] = [stops[i - 2], stops[i - 1], stops[i], stops[i + 1]]; return v0 + ((z - z0) / (z1 - z0)) * (v1 - v0); }
  }
  return stops[stops.length - 1];
}

describe('no jump in a route line as the map zooms (CIV-4919)', () => {
  // Below the handover zoom the overview layer draws, from it the detailed one: one curve across both.
  const width = (z: number) => at(z < ROUTE_DETAIL_MIN_ZOOM ? OVERVIEW_ROUTE_WIDTH_BY_ZOOM : ROUTE_LINE_WIDTH_BY_ZOOM, z);
  const opacity = (z: number) => at(z < ROUTE_DETAIL_MIN_ZOOM ? OVERVIEW_ROUTE_OPACITY_BY_ZOOM : ROUTE_LINE_OPACITY_BY_ZOOM, z);
  it('width and opacity change by no more than a small step between adjacent 0.1 zoom steps, 0 to 20', () => {
    for (let k = 0; k < 200; k++) {
      const [a, b] = [k / 10, (k + 1) / 10];
      expect(Math.abs(width(b) - width(a)), `width jumps between z${a} and z${b}`).toBeLessThanOrEqual(0.06);
      expect(Math.abs(opacity(b) - opacity(a)), `opacity jumps between z${a} and z${b}`).toBeLessThanOrEqual(0.01);
    }
  });
});

describe("Studio's remembered agency dims the rest only while it is in view (CIV-4919)", () => {
  const ttc = { slug: 'ttc', center: [43.7, -79.4], bbox: [43.5, -79.7, 43.9, -79.1] } as never;
  const coloradoSprings = { s: 38.7, w: -104.95, n: 38.95, e: -104.7 };
  const toronto = { s: 43.6, w: -79.5, n: 43.75, e: -79.3 };
  it('no focus (lines at their own width and colour) when the remembered agency is out of view', () => {
    expect(focusAgenciesInView(['ttc'], [ttc], coloradoSprings)).toBeNull();
  });
  it('keeps the focus where the agency is in view, and before the view is known', () => {
    expect(focusAgenciesInView(['ttc'], [ttc], toronto)).toEqual(['ttc']);
    expect(focusAgenciesInView(['ttc'], [ttc], null)).toEqual(['ttc']);
    expect(focusAgenciesInView(null, [ttc], toronto)).toBeNull();
  });
});

describe('faded lines follow the base width, never above it (CIV-4919)', () => {
  it('is 1.25 px at zoom 11, as before, and below the base at every zoom', async () => {
    const { fadedRouteWidthAt, FADED_ROUTE_WIDTH_PX } = await import('../routeStyle');
    expect(fadedRouteWidthAt(11)).toBeCloseTo(FADED_ROUTE_WIDTH_PX);
    for (let i = 0; i < ROUTE_LINE_WIDTH_STOPS.length; i += 2) expect(fadedRouteWidthAt(ROUTE_LINE_WIDTH_STOPS[i])).toBeLessThan(ROUTE_LINE_WIDTH_STOPS[i + 1]);
  });
});
