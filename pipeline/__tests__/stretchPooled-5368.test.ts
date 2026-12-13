// CIV-5368 (Ryan, 2026-12-13, picked 1, his example TTC 504 King Midday "every 3–5"): the pipeline stores combined_frequency's
// reading of a stretch from its first stop, with the same pooledReadingInWindow, so the card and the MCP read one number.
import { describe, expect, it } from 'vitest';
import { stretchMetaPeriods } from '../stretchPeriods';
import { pooledReadingInWindow } from '../stopPools';
import { PERIOD_MINUTES } from '../../shared/config';
import { sharedStretchUnevenLow } from '../../shared/routeCardTrunk';
import { sharedUnevenText } from '../../shared/routeCardRowHelpers';
import { frequencyText } from '../../shared/frequencyDisplay';
import { UNEVEN_SHARED_RANGE_RULE } from '../../shared/unevenSharedRange';
import type { ShapeProperties } from '../../shared/cardTypes';

// The 504 at Spadina (the stretch's first stop): gaps of about 2.5, 2.5 then 5 min. At King & Church (its measuring stop) the
// same cars come in pairs a minute apart, every 5.
const spadina: number[] = [], church: number[] = [];
for (let t = 6 * 60; t < 23 * 60; t += 10) { spadina.push(t, t + 2.5, t + 5); church.push(t + 3, t + 4, t + 9); }

describe('stretch pooled reading (CIV-5368)', () => {
  it('reads the stretch from its first stop with pooledReadingInWindow', () => {
    const meta = stretchMetaPeriods({ times: church } as never, [], spadina);
    const { start, end } = PERIOD_MINUTES.midday;
    expect(meta.pooled?.midday).toBe(Math.round(pooledReadingInWindow(spadina, start, end).value!));
    expect(meta.pooled?.midday).toBe(3);
    expect(meta.pooled?.overnight).toBeUndefined();
  });

  it('TTC 504 Midday: the card line reads "about 3–5 min"', () => {
    const meta = stretchMetaPeriods({ times: church } as never, [], spadina);
    const row = { stretchRole: 'main', stretchMeta: { main: { refStop: 'church', stops: 20, trips: 300, departuresByHour: { 9: 18 }, pooled: meta.pooled } } } as unknown as ShapeProperties;
    const low = sharedStretchUnevenLow({ realTier: [row] }, 'midday', 5);
    expect(sharedUnevenText({ headway: 5, unevenLow: low! })).toBe(frequencyText(3, 5, 'about', { settledRule: UNEVEN_SHARED_RANGE_RULE }));
  });
});
