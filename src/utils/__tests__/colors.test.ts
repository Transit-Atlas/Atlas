import { buildDefaultRouteLineOpacityExpression, buildFocusedRouteLineOpacityExpression, headwayThresholdForZoom, getTierColor, getVehicleStatus, getVehicleColors, getVehicleRgb, getNightServiceColor } from '../../../shared/colors';
import { MAP_ZOOM_DEFAULT_MAX_HEADWAY, MAP_ZOOM_HEADWAY_STEPS } from '../../../shared/rules/limits';
import { createPropertyExpression, latest, type StylePropertySpecification } from '@maplibre/maplibre-gl-style-spec';
import { describe, it, expect } from 'vitest';

/** The real MapLibre evaluation of a line-opacity expression at a zoom (as routeFocus.test does). */
function opacityAt(expression: unknown, properties: Record<string, unknown>, zoom: number): number {
  const compiled = createPropertyExpression(
    expression,
    'layers[0].paint.line-opacity',
    latest.paint_line['line-opacity'] as StylePropertySpecification,
  );
  expect(compiled.result).toBe('success');
  if (compiled.result !== 'success') throw new Error(JSON.stringify(compiled.value));
  return compiled.value.evaluate({ zoom }, { type: 'LineString', properties }) as number;
}

/** The headway ceiling the click gate allows at a zoom, read straight from the one shared steps list. */
function gateCeilingAt(zoom: number): number {
  let ceiling = MAP_ZOOM_DEFAULT_MAX_HEADWAY;
  for (const [z, maxHeadway] of MAP_ZOOM_HEADWAY_STEPS) if (zoom >= z) ceiling = maxHeadway;
  return ceiling;
}

describe('getTierColor', () => {
  it('should return correct color for headway <= 10', () => {
    expect(getTierColor('10')).toBe('#22863a');
    expect(getTierColor('5')).toBe('#22863a');
  });

  it('should return correct color for headway between 10 and 15', () => {
    expect(getTierColor('15')).toBe('#3da44d');
    expect(getTierColor('11')).toBe('#3da44d');
  });

  it('should return correct color for infrequent service', () => {
    expect(getTierColor('90')).toBe('#6b7280');
  });

  it('should handle null or invalid tiers', () => {
    expect(getTierColor(null)).toBe('#6b7280');
    expect(getTierColor('span')).toBe('#6b7280');
    expect(getTierColor('invalid')).toBe('#9ca3af');
  });
});

describe('getVehicleStatus', () => {
  it('should classify delays correctly', () => {
    expect(getVehicleStatus(null)).toBe('no_data');
    expect(getVehicleStatus(-2)).toBe('early');
    expect(getVehicleStatus(-1.5)).toBe('early');
    expect(getVehicleStatus(-1.4)).toBe('on_time');
    expect(getVehicleStatus(0)).toBe('on_time');
    expect(getVehicleStatus(5.4)).toBe('on_time');
    // CIV-1812 item 7: late is more than 5½ min.
    expect(getVehicleStatus(5.5)).toBe('on_time');
    expect(getVehicleStatus(5.6)).toBe('late');
    expect(getVehicleStatus(10)).toBe('late');
  });
});

describe('colour-blind-friendly palette', () => {
  it('keeps each frequency tier mapped to a distinct friendly colour', () => {
    const colors = ['10', '15', '20', '30', '60', 'infrequent'].map(tier => getTierColor(tier, 'friendly'));
    expect(new Set(colors).size).toBe(colors.length);
    expect(colors).toEqual(['#0072b2', '#009e73', '#56b4e9', '#e69f00', '#cc79a7', '#4d4d4d']);
  });

  it('uses the friendly status colours when enabled', () => {
    expect(getVehicleColors('early', 'friendly').border).toBe('#005a8d');
    expect(getVehicleColors('late', 'friendly').border).toBe('#9e3510');
  });

  it('uses a distinct accessible Night Service colour when enabled', () => {
    expect(getNightServiceColor()).toBe('#818cf8');
    expect(getNightServiceColor('friendly')).toBe('#0072b2');
  });
});

describe('buildDefaultRouteLineOpacityExpression', () => {
  it('keeps partial-match dimming inside the top-level zoom expression', () => {
    const expression = buildDefaultRouteLineOpacityExpression(['get', 'headway'], ['==', ['get', 'routeId'], 'partial']);

    // CIV-6206: a step, never an interpolate, which MapLibre blends between whole zooms for a value read per line.
    expect(expression[0]).toBe('step');
    expect(expression[1]).toEqual(['zoom']);
    expect(expression.slice(2).filter((value) => value === 'zoom')).toHaveLength(0);
    expect(expression[expression.indexOf(8) + 1]).toEqual([
      'case',
      ['==', ['get', 'routeId'], 'partial'],
      0.35,
      ['case', ['>', ['get', 'headway'], headwayThresholdForZoom(8)], 0, 0.7],
    ]);
  });

  it('draws exactly the lines the zoom gate lets a click reach, at zooms 3 to 15', () => {
    const expression = buildDefaultRouteLineOpacityExpression(['get', 'headway']);
    for (let zoom = 3; zoom <= 15; zoom++) {
      for (const headway of [10, 15, 20, 30, 60, 61, 10000]) {
        const drawn = opacityAt(expression, { headway }, zoom) > 0;
        expect(drawn, `zoom ${zoom}, headway ${headway}`).toBe(headway <= gateCeilingAt(zoom));
      }
    }
  });

  it('holds that gate between whole zooms, where a blended value would draw a line early', () => {
    const expression = buildDefaultRouteLineOpacityExpression(['get', 'headway']);
    for (const zoom of [3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 12.5, 14.5]) {
      for (const headway of [10, 15, 20, 30, 60, 61, 10000]) {
        const drawn = opacityAt(expression, { headway }, zoom) > 0;
        expect(drawn, `zoom ${zoom}, headway ${headway}`).toBe(headway <= gateCeilingAt(zoom));
      }
    }
  });

  it('keeps the opacity ramp a line that passes the gate already had', () => {
    const expression = buildDefaultRouteLineOpacityExpression(['get', 'headway']);
    for (const [zoom, opacity] of [[3, 0.7], [8, 0.7], [11, 0.8], [14, 0.9], [15, 0.9]] as const) {
      expect(opacityAt(expression, { headway: 10 }, zoom), `zoom ${zoom}`).toBeCloseTo(opacity);
    }
  });
});

describe('buildFocusedRouteLineOpacityExpression', () => {
  it('dims background routes while keeping the selected route fully visible', () => {
    const expression = buildFocusedRouteLineOpacityExpression(['==', ['get', 'routeId'], 'selected'], ['get', 'headway']);

    expect(expression[0]).toBe('step');
    expect(expression[expression.indexOf(8) + 1]).toEqual([
      'case',
      ['==', ['get', 'routeId'], 'selected'],
      1,
      ['case', ['>', ['get', 'headway'], headwayThresholdForZoom(8)], 0, 0.18],
    ]);
  });

  it('dims background routes more strongly in the accessible palette', () => {
    const expression = buildFocusedRouteLineOpacityExpression(
      ['==', ['get', 'routeId'], 'selected'],
      ['get', 'headway'],
      'friendly',
    );

    expect(expression[expression.indexOf(8) + 1]).toEqual([
      'case',
      ['==', ['get', 'routeId'], 'selected'],
      1,
      ['case', ['>', ['get', 'headway'], headwayThresholdForZoom(8)], 0, 0.16],
    ]);
  });

  it('draws background lines exactly where the zoom gate does, selected lines everywhere', () => {
    const expression = buildFocusedRouteLineOpacityExpression(['==', ['get', 'routeId'], 'selected'], ['get', 'headway']);
    for (let zoom = 3; zoom <= 15; zoom++) {
      for (const headway of [10, 15, 20, 30, 60, 61, 10000]) {
        const background = opacityAt(expression, { routeId: 'other', headway }, zoom) > 0;
        expect(background, `background zoom ${zoom}, headway ${headway}`).toBe(headway <= gateCeilingAt(zoom));
        expect(opacityAt(expression, { routeId: 'selected', headway }, zoom), `selected zoom ${zoom}, headway ${headway}`).toBe(1);
      }
    }
    for (const zoom of [4.5, 5.5, 6.5, 7.5, 8.5]) {
      for (const headway of [15, 30, 61]) {
        const background = opacityAt(expression, { routeId: 'other', headway }, zoom) > 0;
        expect(background, `background zoom ${zoom}, headway ${headway}`).toBe(headway <= gateCeilingAt(zoom));
      }
    }
  });

  it('keeps the friendly background ramp a passing line already had', () => {
    const expression = buildFocusedRouteLineOpacityExpression(['==', ['get', 'routeId'], 'selected'], ['get', 'headway'], 'friendly');
    for (const [zoom, opacity] of [[3, 0.16], [8, 0.16], [11, 0.18], [14, 0.2], [15, 0.2]] as const) {
      expect(opacityAt(expression, { routeId: 'other', headway: 10 }, zoom), `zoom ${zoom}`).toBeCloseTo(opacity);
    }
  });
});

describe('getVehicleRgb (Live dots)', () => {
  it('is the cards\' status fill, unchanged in the default palette', () => {
    expect(getVehicleRgb('on_time')).toEqual([56, 161, 105]);
    expect(getVehicleRgb('early')).toEqual([49, 130, 206]);
    expect(getVehicleRgb('late')).toEqual([220, 38, 38]);
    expect(getVehicleRgb('no_data')).toEqual([113, 128, 150]);
  });

  it('follows colour-vision mode', () => {
    expect(getVehicleRgb('late', 'friendly')).toEqual([196, 69, 22]);
    expect(getVehicleRgb('on_time', 'friendly')).toEqual([0, 158, 115]);
  });
});

describe('the palettes keep their colours after the move to shared/rules/colours.ts (rules audit move 8)', () => {
  it('gives each tier, in both modes, the colour it had', async () => {
    const { getHeadwayTiers } = await import('../../../shared/colors');
    expect(getHeadwayTiers('default').map(t => [t.max, t.color])).toEqual([[10, '#22863a'], [15, '#3da44d'], [20, '#f59e0b'], [30, '#e07b2a'], [60, '#92400e'], [Infinity, '#6b7280']]);
    expect(getHeadwayTiers('friendly').map(t => [t.max, t.color, t.label])).toEqual(getHeadwayTiers('default').map((t, i) => [t.max, ['#0072b2', '#009e73', '#56b4e9', '#e69f00', '#cc79a7', '#4d4d4d'][i], t.label]));
  });
});
