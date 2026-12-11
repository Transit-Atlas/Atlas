import { describe, expect, it } from 'vitest';
import { AIRPORTS, landableAt, landableCount } from '../../src/data/airportHourly';

// CIV-5007: the counting method and its tests moved to Transit-Atlas/Atlas-Airports (code/airportHourly.ts); this checks
// the figures file the story reads.
describe('the airport story data (CIV-1550)', () => {
    it('reads the committed data file', () => {
        expect(AIRPORTS).toHaveLength(157);
        const yul = AIRPORTS.find(a => a.code === 'YUL')!;
        expect(yul.weekly.downtown).toBe(168);
        const yqr = AIRPORTS.find(a => a.code === 'YQR')!;
        expect([8, 9, 15, 16].map(h => landableAt(yqr, 'wk', h))).toEqual([true, false, false, true]);
        expect(landableCount(AIRPORTS, 'wk', 3, 'any')).toBeGreaterThanOrEqual(landableCount(AIRPORTS, 'wk', 3));
    });
});
