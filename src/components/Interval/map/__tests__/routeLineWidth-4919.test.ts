import { describe, it, expect } from 'vitest';
import { ROUTE_LINE_WIDTH_STOPS, OVERVIEW_ROUTE_WIDTH_BY_ZOOM, ROUTE_LINE_WIDTH_BY_ZOOM, ROUTE_LINE_OPACITY_BY_ZOOM, OVERVIEW_ROUTE_OPACITY_BY_ZOOM } from '../routeStyle';
import { focusAgenciesInView } from '../useFocusAgencyInView';
import { ROUTE_DETAIL_MIN_ZOOM, buildFriendlyRouteWidthExpression } from '../routeStyle';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('route line width (CIV-4919)', () => {
  it('a line keeps its width through the overview-to-detail swap: the two layers draw one curve', () => {
    // CIV-4919 (Ryan, 2026-12-09: "the zoom line thickness issue iss till happening"): the overview had its own ramp that
    // every route paint replaced with the detailed curve, so the two drifted apart below zoom 8.
    expect(OVERVIEW_ROUTE_WIDTH_BY_ZOOM).toEqual(ROUTE_LINE_WIDTH_BY_ZOOM);
    expect(ROUTE_LINE_WIDTH_STOPS[0]).toBe(ROUTE_DETAIL_MIN_ZOOM);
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

/** A zoom interpolation whose outputs are `case` expressions, read for one feature: `pick` takes a case and returns its value. */
function atCase(expr: readonly unknown[], z: number, pick: (c: unknown[]) => number): number {
  const stops = (expr.slice(3) as unknown[]).map((v, i) => (i % 2 === 1 ? pick(v as unknown[]) : v)) as number[];
  return at(['interpolate', ['linear'], ['zoom'], ...stops], z);
}

describe('rendered route width from zoom 7 to 10, every 0.25 (CIV-4919)', () => {
  const zooms = Array.from({ length: 13 }, (_, k) => 7 + k / 4);
  // The default map, both layers (5182, Spadina Ave, 2026-12-14: 1.80 from 7 to 8, then 1.82, 1.83 ... 1.93 at 10).
  it('the default map: one width curve, no step at the swap', () => {
    const table = zooms.map(z => [z, at(OVERVIEW_ROUTE_WIDTH_BY_ZOOM, z), at(ROUTE_LINE_WIDTH_BY_ZOOM, z)]);
    for (const [z, overview, detail] of table) expect(overview, `zoom ${z}`).toBeCloseTo(detail, 6);
    expect(table.map(([, w]) => Number(w.toFixed(2)))).toEqual([1.8, 1.8, 1.8, 1.8, 1.8, 1.82, 1.83, 1.85, 1.87, 1.88, 1.9, 1.92, 1.93]);
  });

  it('colour-vision mode: its base line follows the same curve, its frequent lines the same curve plus their extra', () => {
    const friendly = buildFriendlyRouteWidthExpression(['get', 'h']);
    const base = (c: unknown[]) => c[c.length - 1] as number;
    const every10 = (c: unknown[]) => c[2] as number;
    for (const z of zooms) {
      expect(atCase(friendly, z, base), `zoom ${z}`).toBeCloseTo(at(ROUTE_LINE_WIDTH_BY_ZOOM, z), 6);
      expect(atCase(friendly, z, every10) - atCase(friendly, z, base), `zoom ${z}`).toBeCloseTo(0.8, 6);
    }
  });

  it('the route layers always take one width together (setRouteLayerWidth), never one layer on its own', () => {
    const styling = readFileSync(join(import.meta.dirname, '..', 'useRouteStyling.ts'), 'utf8');
    expect(styling).not.toMatch(/setLineWidth\(map, '(overview-routes|routes|local-routes)-layer'/);
  });
});
