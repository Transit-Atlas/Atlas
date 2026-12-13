// CIV-5368 (Ryan, 2026-12-13, picked 1: "Both say \"every 3–5 min\""): a card Shared stretch line reads a range where
// combined_frequency's reading of the stretch (stretchMeta.main.pooled, the pipeline's pooledReadingInWindow) is below its
// figure, through the one range formatter under its settled rule.
import { describe, expect, it } from 'vitest';
import { UNEVEN_SHARED_RANGE_RULE } from '../unevenSharedRange';
import { frequencyText } from '../frequencyDisplay';
import { sharedUnevenText } from '../routeCardRowHelpers';
import { sharedStretchUnevenLow } from '../routeCardTrunk';
import type { ShapeProperties } from '../cardTypes';

const stretchRow = (pooled: Record<string, number>) => ({ stretchRole: 'main', stretchMeta: { main: { refStop: 'church', stops: 20, trips: 300, departuresByHour: { 9: 18 }, pooled } } }) as unknown as ShapeProperties;

describe('uneven shared stretches read as a range (CIV-5368)', () => {
  it('TTC 504 King, Midday: combined reads 3 beside the card\'s 5, so the line reads "about 3–5 min"', () => {
    const low = sharedStretchUnevenLow({ realTier: [stretchRow({ midday: 3 })] }, 'midday', 5);
    expect(low).toBe(3);
    expect(sharedUnevenText({ headway: 5, unevenLow: low! })).toBe(frequencyText(3, 5, 'about', { settledRule: UNEVEN_SHARED_RANGE_RULE }));
    expect(sharedUnevenText({ headway: 5, unevenLow: low! })).not.toBe(frequencyText(3, 5, 'about'));
  });

  it('Kingston 702, PM peak: combined reads the card\'s own 15, so no range', () => {
    expect(sharedStretchUnevenLow({ realTier: [stretchRow({ pmPeak: 15 })] }, 'pmPeak', 15)).toBeNull();
    expect(sharedUnevenText({ headway: 15 })).toBeUndefined();
  });

  it('no range without the reading (an older release), at a slower reading, or overnight', () => {
    expect(sharedStretchUnevenLow({ realTier: [stretchRow({})] }, 'midday', 5)).toBeNull();
    expect(sharedStretchUnevenLow({ realTier: [stretchRow({ midday: 7 })] }, 'midday', 5)).toBeNull();
    expect(sharedStretchUnevenLow({ realTier: [stretchRow({ overnight: 3 })] }, 'overnight', 5)).toBeNull();
  });
});
