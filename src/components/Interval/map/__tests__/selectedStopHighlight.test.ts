import { describe, expect, it, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { ACCENT_COLOUR, BORDER_PRIMARY } from '../../../../../shared/rules/colours';
import { stopDotPaint } from '../stopStyle';
import { applyStopVisibility } from '../useRouteStyling';

/** The match on a stop feature's agencySlug::stopId key, as routeStyle builds it for route features. */
const matchExpr = (key: string) => ['==', ['concat', ['coalesce', ['get', 'agencySlug'], ''], '::', ['coalesce', ['get', 'stopId'], '']], key];

/** Just enough of MapLibre expression evaluation for these paint cases: get, coalesce, concat, ==, case. */
function evalExpr(expr: unknown, props: Record<string, unknown>): unknown {
  if (!Array.isArray(expr)) return expr;
  const [op, ...args] = expr;
  switch (op) {
    case 'get': return props[args[0] as string] ?? null;
    case 'coalesce': {
      for (const a of args) { const v = evalExpr(a, props); if (v != null) return v; }
      return null;
    }
    case 'concat': return args.map(a => String(evalExpr(a, props))).join('');
    case '==': return evalExpr(args[0], props) === evalExpr(args[1], props);
    case 'case': return evalExpr(args[0], props) ? evalExpr(args[1], props) : evalExpr(args[2], props);
    default: throw new Error(`unexpected expression op ${String(op)}`);
  }
}

describe('the selected stop dot (highlight paint reads its own feature, not feature-state)', () => {
  it('colours only the picked stop in the accent, in both themes', () => {
    for (const light of [true, false]) {
      const paint = stopDotPaint(light, 'ttc::1234');
      const match = matchExpr('ttc::1234');
      const dim = light ? '#9ca3af' : 'rgba(255, 255, 255, 0.3)';
      const border = light ? BORDER_PRIMARY.light : BORDER_PRIMARY.dark;
      expect(paint['circle-color']).toEqual(['case', match, light ? ACCENT_COLOUR.light : ACCENT_COLOUR.dark, dim]);
      expect(paint['circle-stroke-color']).toEqual(['case', match, '#ffffff', border]);
      // Its own agency's feature at the stop is picked out; the same stopId served by another
      // agency, and another stop of the same agency, stay dim.
      const colour = (props: Record<string, unknown>) => evalExpr(paint['circle-color'], props);
      expect(colour({ agencySlug: 'ttc', stopId: '1234' })).toBe(light ? ACCENT_COLOUR.light : ACCENT_COLOUR.dark);
      expect(colour({ agencySlug: 'go', stopId: '1234' })).toBe(dim);
      expect(colour({ agencySlug: 'ttc', stopId: '5678' })).toBe(dim);
    }
  });

  it('draws every dot plain with no stop picked, as the page maps that share this paint expect', () => {
    for (const light of [true, false]) {
      const dim = light ? '#9ca3af' : 'rgba(255, 255, 255, 0.3)';
      const border = light ? BORDER_PRIMARY.light : BORDER_PRIMARY.dark;
      expect(stopDotPaint(light)['circle-color']).toBe(dim);
      expect(stopDotPaint(light, null)['circle-stroke-color']).toBe(border);
    }
    expect(JSON.stringify(stopDotPaint(true, 'ttc::1234'))).not.toContain('feature-state');
  });

  it('applyStopVisibility sets that paint on the stops layer, and plain paint when the pick clears', () => {
    const setFilter = vi.fn();
    const setPaintProperty = vi.fn();
    const map = { setFilter, setPaintProperty } as unknown as maplibregl.Map;
    const base = { showRouteLayers: true, stopZoomTier: 3, routesForStop: null, lightMode: true };
    applyStopVisibility(map, true, { ...base, selectedStop: 'ttc::1234' });
    expect(setPaintProperty).toHaveBeenCalledWith('stops-layer', 'circle-color', stopDotPaint(true, 'ttc::1234')['circle-color']);
    expect(setPaintProperty).toHaveBeenCalledWith('stops-layer', 'circle-stroke-color', stopDotPaint(true, 'ttc::1234')['circle-stroke-color']);
    setPaintProperty.mockClear();
    applyStopVisibility(map, true, { ...base, selectedStop: null });
    expect(setPaintProperty).toHaveBeenCalledWith('stops-layer', 'circle-color', '#9ca3af');
    expect(setFilter).toHaveBeenCalled();
  });
});
