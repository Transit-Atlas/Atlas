import { describe, expect, it } from 'vitest';
import { liveBandNow } from '../apps/live/components/liveBandNow';
import { PERIOD_BANDS_ONLY } from '../apps/live/components/sections/figures';
import { PERIOD_KEYS } from '../../shared/rules/periods';

// CIV-1451: the Live map's time menu matches the map: no All day, opening on the agency's current period.
describe('Live map time of day', () => {
  it('offers the periods only, never All day', () => {
    // CIV-5478: all six, Late and Overnight included.
    expect(PERIOD_BANDS_ONLY.map(([k]) => k)).toEqual(PERIOD_KEYS);
  });
  it('opens on the agency\'s current period, Late and Overnight included (CIV-5478: no Evening fallback)', () => {
    const at = (iso: string) => liveBandNow('America/Toronto', new Date(iso));
    expect(at('2026-11-13T13:30:00Z')).toBe('amPeak'); // 8:30 AM Toronto
    expect(at('2026-11-13T17:00:00Z')).toBe('midday'); // noon
    expect(at('2026-11-13T21:00:00Z')).toBe('pmPeak'); // 4 PM
    expect(at('2026-11-14T01:00:00Z')).toBe('evening'); // 8 PM
    expect(at('2026-11-14T04:30:00Z')).toBe('late'); // 11:30 PM
    expect(at('2026-11-14T08:00:00Z')).toBe('overnight'); // 3 AM
  });
});
