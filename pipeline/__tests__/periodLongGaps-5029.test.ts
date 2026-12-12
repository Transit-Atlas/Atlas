import { describe, expect, it } from 'vitest';
import { periodLongGaps, periodOneGap } from '../periodEdges';

// CIV-5029 (Ryan, 2026-12-10, CIV-4831, picked 1: "A card names up to two long waits ... with three or more it names none"):
// a row's own D6 reading names up to two long waits; the stretch's (periodOneGap) still takes exactly one. Midday 9:00-15:00.
const at = (gaps: number[]) => gaps.reduce<number[]>((t, g) => [...t, t[t.length - 1] + g], [9 * 60 + 5]);
const START = 9 * 60, END = 15 * 60;

describe('CIV-5029: a row\'s D6 reading with up to two long waits', () => {
  it('one long wait reads as before', () => {
    const t = at([20, 20, 20, 50, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20]);
    expect(periodLongGaps(t, START, END)).toEqual({ every: 20, gap: 50 });
    expect(periodOneGap(t, START, END)).toEqual({ every: 20, gap: 50 });
  });

  it('two long waits are both carried, the longest as the row\'s gap; the stretch reading still takes none', () => {
    const t = at([20, 20, 40, 20, 20, 20, 50, 20, 20, 20, 20, 20, 20, 20]);
    expect(periodLongGaps(t, START, END)).toEqual({ every: 20, gap: 50, gaps: [40, 50] });
    expect(periodOneGap(t, START, END)).toBeNull();
  });

  it('three long waits name none', () => {
    const t = at([20, 40, 20, 20, 40, 20, 20, 50, 20, 20, 20, 20, 20, 20]);
    expect(periodLongGaps(t, START, END)).toBeNull();
  });
});
