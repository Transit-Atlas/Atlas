import { describe, expect, it } from 'vitest';
import { SPARKLINE_HOURS } from '../../../shared/config';
import { slowerDirectionKey } from '../slowerDirection';
import type { HeadwayByHour } from '../../hooks/useAgencyData';

// CIV-4264: slowerDirectionKey moved out of HeadwaySparkline.tsx and reads shared median instead of its own medianOf.
// The old function, kept here word for word, must pick the same direction every time.
function oldMedianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function oldSlowerDirectionKey(options: { key: string; byHour: HeadwayByHour }[] | undefined): string | null {
  let best: { key: string; typical: number; mean: number } | null = null;
  for (const option of options ?? []) {
    const values = SPARKLINE_HOURS.map(h => option.byHour[h]).filter((v): v is number => v != null && v > 0);
    if (values.length === 0) continue;
    const typical = oldMedianOf(values);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    if (!best || typical > best.typical || (typical === best.typical && mean > best.mean)) {
      best = { key: option.key, typical, mean };
    }
  }
  return best?.key ?? options?.[0]?.key ?? null;
}

describe('slowerDirectionKey (CIV-4264)', () => {
  it('a full tie keeps the first direction', () => {
    expect(slowerDirectionKey([{ key: 'a', byHour: { 7: 20, 8: 10 } }, { key: 'b', byHour: { 8: 10, 7: 20 } }])).toBe('a');
  });

  it('a tie on the typical wait goes to the longer average', () => {
    expect(slowerDirectionKey([{ key: 'a', byHour: { 7: 10, 8: 10, 9: 10 } }, { key: 'b', byHour: { 7: 10, 8: 10, 9: 40 } }])).toBe('b');
  });

  it('empty hours (missing, null, zero) are skipped; a direction with none never wins', () => {
    expect(slowerDirectionKey([{ key: 'none', byHour: { 7: 0, 8: null as unknown as number } }, { key: 'b', byHour: { 7: 5 } }])).toBe('b');
    expect(slowerDirectionKey([{ key: 'x', byHour: {} }, { key: 'y', byHour: {} }])).toBe('x');
    expect(slowerDirectionKey([])).toBeNull();
    expect(slowerDirectionKey(undefined)).toBeNull();
  });

  it('picks exactly what the old function picked, over many generated direction pairs', () => {
    let seed = 42;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let n = 0; n < 5000; n++) {
      const options = ['east', 'west', 'north'].slice(0, 1 + (n % 3)).map(key => {
        const byHour: HeadwayByHour = {};
        for (const h of SPARKLINE_HOURS) {
          const r = rand();
          if (r < 0.3) continue;
          byHour[h] = r < 0.35 ? 0 : [5, 7.5, 10, 12, 15, 20, 30, 60][Math.floor(rand() * 8)];
        }
        return { key, byHour };
      });
      expect(slowerDirectionKey(options)).toBe(oldSlowerDirectionKey(options));
    }
  });
});
