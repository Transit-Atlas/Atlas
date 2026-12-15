import { describe, expect, it } from 'vitest';
import { drawnFilters } from '../useDrawnFilters';

// CIV-6062: opened from a filtered map, History drew by the map's filters while its own chips showed others.
describe('drawnFilters', () => {
  const map = { maxHeadway: 10, day: 'Saturday' as const, period: 'evening' as const, modes: new Set([1]), agencies: new Set(['ttc']) };
  const every = new Set(['ttc', 'kingston']);

  it('the main map draws by its own settings', () => {
    expect(drawnFilters(null, map, every)).toBe(map);
  });

  it('History draws by the settings its chips show, with every mode and every agency it covers', () => {
    const drawn = drawnFilters({ maxHeadway: Infinity, day: 'Weekday', period: 'midday' }, map, every);
    expect(drawn).toEqual({ maxHeadway: Infinity, day: 'Weekday', period: 'midday', modes: new Set(), agencies: every });
  });
});
