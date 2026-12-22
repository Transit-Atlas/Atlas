// CIV-6569 (#1893): a stop card's route row hovers with only its routeKey. Once that route was selected, hoveredLineMatch tested
// directionId and headsign against `undefined`, and MapLibre rejected the line styling ("line-opacity[1][2][2]: 'undefined' value
// invalid"). Every test it builds now carries a real value, and a route-only hover adds none (the whole route lights).
import { describe, expect, it } from 'vitest';
import { hoveredLineMatch } from '../hoveredLineMatch';

const hasUndefined = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.some(hasUndefined));

describe('a hover that names only its route builds no test on missing fields (CIV-6569)', () => {
  it('a stop card route row (routeKey only) adds no line tests', () => {
    expect(hoveredLineMatch({ routeKey: 'ttc::504' })).toEqual([]);
  });
  it('a row with a direction but no destination tests only the direction', () => {
    expect(hoveredLineMatch({ routeKey: 'ttc::504', directionId: 0 })).toEqual([['==', ['get', 'directionId'], 0]]);
  });
  it('no test ever carries undefined', () => {
    for (const hover of [{}, { directionId: 1 }, { headsign: 'Dundas West' }, { routeVariant: '' }, { directionId: 0, headsigns: ['A', 'B'] }]) {
      expect(hasUndefined(hoveredLineMatch(hover))).toBe(false);
    }
  });
});
