// CIV-5368: the pipeline stores combined_frequency's reading of a stretch's departures per part of the day, with the same
// pooledReadingInWindow, so the card and the MCP read the same number (TTC 504-shaped Midday: 2.5, 2.5, 5 min gaps).
import { describe, expect, it } from 'vitest';
import { stretchMetaPeriods } from '../stretchPeriods';
import { pooledReadingInWindow } from '../stopPools';
import { PERIOD_MINUTES } from '../../shared/config';

describe('stretch pooled reading (CIV-5368)', () => {
  it('is pooledReadingInWindow of the stretch times, per part of the day', () => {
    const times: number[] = [];
    for (let t = 6 * 60; t < 23 * 60; t += 10) times.push(t, t + 2.5, t + 5);
    const meta = stretchMetaPeriods({ times } as never);
    const { start, end } = PERIOD_MINUTES.midday;
    expect(meta.pooled?.midday).toBe(Math.round(pooledReadingInWindow(times, start, end).value!));
    expect(meta.pooled?.overnight).toBeUndefined();
  });
});
