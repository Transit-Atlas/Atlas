// CIV-5368 (Ryan, 2026-12-13, picked 1: "Both say \"every 3–5 min\""): uneven service on a shared stretch reads as a range, its average
// wait to its typical one, on the route card's Shared stretch line and in combined_frequency, through the one range formatter.
// TTC 504 King, weekday Midday at King & Church: trips about 2.5, 2.5, then 5 min apart (107 in 6 hours); card "every 5", tool "every 3".
import { describe, expect, it } from 'vitest';
import { UNEVEN_SHARED_RANGE_RULE, unevenLowEnd } from '../unevenSharedRange';
import { frequencyText } from '../frequencyDisplay';
import { sharedUnevenText } from '../routeCardRowHelpers';
import { sharedStretchUnevenLow } from '../routeCardTrunk';
import type { ShapeProperties } from '../cardTypes';

describe('uneven shared stretches read as a range (CIV-5368)', () => {
  it('the low end is the window over the trips, only where that is shorter than the figure', () => {
    expect(unevenLowEnd(107, 360, 5)).toBe(3);
    expect(unevenLowEnd(72, 360, 5)).toBeNull();
    expect(unevenLowEnd(0, 360, 5)).toBeNull();
  });

  it('the range shows below the one range rule\'s 5-minute floor under the settled rule', () => {
    expect(frequencyText(3, 5, 'about', { settledRule: UNEVEN_SHARED_RANGE_RULE })).not.toBe(frequencyText(3, 5, 'about'));
    expect(sharedUnevenText({ headway: 5, unevenLow: 3 })).toBe(frequencyText(3, 5, 'about', { settledRule: UNEVEN_SHARED_RANGE_RULE }));
    expect(sharedUnevenText({ headway: 5 })).toBeUndefined();
  });

  it('the card reads its main stretch\'s trips in the period', () => {
    const departuresByHour = Object.fromEntries([9, 10, 11, 12, 13, 14].map(h => [h, h === 14 ? 17 : 18]));
    const row = { stretchRole: 'main', stretchMeta: { main: { refStop: 'church', departuresByHour } } } as unknown as ShapeProperties;
    expect(sharedStretchUnevenLow({ realTier: [row] }, 'midday', 5)).toBe(3);
    expect(sharedStretchUnevenLow({ realTier: [row] }, 'midday', 3)).toBeNull();
  });

});
