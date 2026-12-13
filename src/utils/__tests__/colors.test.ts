import { buildDefaultRouteLineOpacityExpression, buildFocusedRouteLineOpacityExpression, headwayThresholdForZoom, getTierColor, getVehicleStatus, getVehicleColors, getVehicleRgb, getNightServiceColor } from '../../../shared/colors';
import { describe, it, expect } from 'vitest';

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

    expect(expression[0]).toBe('interpolate');
    expect(expression[2]).toEqual(['zoom']);
    expect(expression.slice(3).filter((value) => value === 'zoom')).toHaveLength(0);
    expect(expression[4]).toEqual([
      'case',
      ['==', ['get', 'routeId'], 'partial'],
      0.35,
      ['case', ['>', ['get', 'headway'], headwayThresholdForZoom(8)], 0, 0.7],
    ]);
  });
});

describe('buildFocusedRouteLineOpacityExpression', () => {
  it('dims background routes while keeping the selected route fully visible', () => {
    const expression = buildFocusedRouteLineOpacityExpression(['==', ['get', 'routeId'], 'selected'], ['get', 'headway']);

    expect(expression[0]).toBe('interpolate');
    expect(expression[4]).toEqual([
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

    expect(expression[4]).toEqual([
      'case',
      ['==', ['get', 'routeId'], 'selected'],
      1,
      ['case', ['>', ['get', 'headway'], headwayThresholdForZoom(8)], 0, 0.16],
    ]);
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
