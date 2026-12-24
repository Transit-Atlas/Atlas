import { describe, expect, it } from 'vitest';
import { createPropertyExpression, latest, type StylePropertySpecification } from '@maplibre/maplibre-gl-style-spec';
import { HEADWAY_TIERS } from '../../../../../shared/colors';
import {
  FREQUENT_SERVICE_WIDTH_BY_ZOOM,
  NIGHT_SERVICE_WIDTH_BY_ZOOM,
  OVERLAY_ROUTE_OPACITY,
  RESEARCH_OVERLAY_LAYERS,
  frequentServiceColorExpression,
  researchOverlayPaint,
  selectedRouteFade,
  liveContextPaint,
  LIVE_CONTEXT_OPACITY,
  FADED_ROUTE_WIDTH_PX,
  fadedRouteWidthAt,
  SELECTED_ROUTE_WIDTH_PX,
} from '../routeStyle';
import { FOCUS_DIM_OPACITY, hoveredRowOverlayOpacity, selectionFadeOverlayOpacity } from '../../../../utils/routeFocus';

type Prop = 'line-opacity' | 'line-width' | 'line-color';

function evaluate(property: Prop, expression: unknown, properties: Record<string, unknown>, zoom = 11) {
  const compiled = createPropertyExpression(
    expression,
    `layers[0].paint.${property}`,
    latest.paint_line[property] as StylePropertySpecification,
  );
  expect(compiled.result).toBe('success');
  if (compiled.result !== 'success') throw new Error(JSON.stringify(compiled.value));
  return compiled.value.evaluate({ zoom }, { type: 'LineString', properties });
}

const selected = { agencySlug: 'ttc', routeId: '501' };
const other = { agencySlug: 'ttc', routeId: '504' };

describe('research overlay fade (Night and Frequent Service)', () => {
  it('lists both overlay layers with their own default width', () => {
    expect(RESEARCH_OVERLAY_LAYERS.map(l => [l.id, l.width])).toEqual([
      ['night-service-routes-layer', NIGHT_SERVICE_WIDTH_BY_ZOOM],
      ['frequent-service-routes-layer', FREQUENT_SERVICE_WIDTH_BY_ZOOM],
    ]);
  });

  it('with nothing selected, keeps the layer opacity and its own width', () => {
    for (const { width } of RESEARCH_OVERLAY_LAYERS) {
      const paint = researchOverlayPaint(width, null);
      expect(paint.opacity).toBe(OVERLAY_ROUTE_OPACITY);
      expect(paint.width).toBe(width);
    }
  });

  it('with a route selected, the selected route stays bright and the rest fade with the shared focus paint', () => {
    for (const { width } of RESEARCH_OVERLAY_LAYERS) {
      const paint = researchOverlayPaint(width, 'ttc::501');
      expect(evaluate('line-opacity', paint.opacity, selected)).toBe(1);
      expect(evaluate('line-opacity', paint.opacity, other)).toBe(0.18);
      expect(evaluate('line-width', paint.width, selected)).toBe(3.5);
      expect(evaluate('line-width', paint.width, other)).toBe(1.25);
    }
  });

  it('never draws the selected route thinner than it was unselected', () => {
    const night = researchOverlayPaint(NIGHT_SERVICE_WIDTH_BY_ZOOM, 'ttc::501');
    expect(evaluate('line-width', night.width, selected, 17)).toBe(4.5);
    const frequent = researchOverlayPaint(FREQUENT_SERVICE_WIDTH_BY_ZOOM, 'ttc::501');
    expect(evaluate('line-width', frequent.width, { ...selected, frequentServiceBand: '15' }, 17)).toBe(6);
    expect(evaluate('line-width', frequent.width, { ...other, frequentServiceBand: '15' }, 17)).toBeCloseTo(fadedRouteWidthAt(17));
  });
});

describe('frequent service colour and width', () => {
  it('default colours are the every-15 and every-30 tier colours', () => {
    const color = frequentServiceColorExpression('default');
    const tier = (max: number) => HEADWAY_TIERS.find(t => t.max === max)!.color;
    const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const asRgb = (c: any) => [c.r, c.g, c.b];
    expect(asRgb(evaluate('line-color', color, { frequentServiceBand: '15' }))).toEqual(rgb(tier(15)));
    expect(asRgb(evaluate('line-color', color, { frequentServiceBand: '30' }))).toEqual(rgb(tier(30)));
  });

  it('every-15 lines are wider than every-30 lines at each zoom', () => {
    for (const [zoom, w15, w30] of [[8, 3.2, 2.0], [11, 3.8, 2.5], [14, 4.6, 3.2], [17, 6.0, 4.5]]) {
      expect(evaluate('line-width', FREQUENT_SERVICE_WIDTH_BY_ZOOM, { frequentServiceBand: '15' }, zoom)).toBeCloseTo(w15);
      expect(evaluate('line-width', FREQUENT_SERVICE_WIDTH_BY_ZOOM, { frequentServiceBand: '30' }, zoom)).toBeCloseTo(w30);
    }
  });
});

// CIV-3824 (#2117), Ryan on TTC 510: "like right now I can barely tell that I have a route selected". The routes behind a
// selection kept the regular width (2.5 px beside 3.5) while every other focus drew them at the faded width.
describe('a selected route stands out (CIV-3824)', () => {
  const match = ['==', ['get', 'routeId'], '501'];

  it('draws every other route at the faded width and opacity at every zoom, the same as the other focus states', () => {
    const { opacity, width } = selectedRouteFade(match);
    for (const zoom of [8, 11, 14, 17]) {
      expect(evaluate('line-width', width, selected, zoom)).toBe(SELECTED_ROUTE_WIDTH_PX);
      // CIV-4919: the faded width follows the base width's zoom curve, scaled (1.25 px at zoom 11).
      expect(evaluate('line-width', width, other, zoom)).toBeCloseTo(fadedRouteWidthAt(zoom));
      expect(evaluate('line-opacity', opacity, selected, zoom)).toBe(1);
      expect(evaluate('line-opacity', opacity, other, zoom)).toBe(FOCUS_DIM_OPACITY);
    }
  });

  it('a layer drawn over the route lines shows only the selection, so the fade is not stacked twice', () => {
    expect(evaluate('line-opacity', selectionFadeOverlayOpacity(match), selected)).toBe(1);
    expect(evaluate('line-opacity', selectionFadeOverlayOpacity(match), other)).toBe(0);
    // CIV-6749: hovering a row of its card never brings the other routes' pieces back.
    expect(evaluate('line-opacity', hoveredRowOverlayOpacity(match, match), selected)).toBe(1);
    expect(evaluate('line-opacity', hoveredRowOverlayOpacity(false, match), selected)).toBe(0.4);
    expect(evaluate('line-opacity', hoveredRowOverlayOpacity(false, match), other)).toBe(0);
  });
});

// CIV-3814 (Ryan, 2026-12-02, Live map with TTC 7 picked: "should we bettr "dim" the non-selected routes too", picked 1):
// Live's context lines step back behind a pick exactly as the main map's routes do, opacity and width, not at their own
// regular width.
describe("Live's context lines fade behind a picked route as the main map's do (CIV-3814)", () => {
  it('draws the other routes at the faded width and opacity, the pick at the selected width', () => {
    const focus = liveContextPaint('ttc::501');
    for (const zoom of [8, 11, 14, 17]) {
      expect(evaluate('line-width', focus.width, other, zoom)).toBeCloseTo(fadedRouteWidthAt(zoom));
      expect(evaluate('line-width', focus.width, selected, zoom)).toBe(SELECTED_ROUTE_WIDTH_PX);
      expect(evaluate('line-opacity', focus.opacity, other, zoom)).toBe(FOCUS_DIM_OPACITY);
    }
  });

  it('with nothing picked, every context line is drawn at its own regular width and opacity', () => {
    const focus = liveContextPaint(null);
    expect(evaluate('line-width', focus.width, other, 14)).toBeGreaterThan(FADED_ROUTE_WIDTH_PX);
    expect(evaluate('line-opacity', focus.opacity, other, 14)).toBe(LIVE_CONTEXT_OPACITY);
  });
});
