/**
 * CIV-5368 (Ryan, 2026-12-13, picked 1): combined_frequency gives a route the card's uneven range where its own reading here
 * is the range's short end (TTC 504 Spadina to Sumach, Midday: "every 3" beside the card's "about 3–5").
 */
import { describe, expect, it } from 'vitest';
import { periodKeysInWindow, unevenStretchEvery } from './tripTools';
import { frequencyText } from '../shared/frequencyDisplay';
import { headwayEvery } from '../shared/headwayText';
import { UNEVEN_SHARED_RANGE_RULE } from '../shared/unevenSharedRange';

describe('combined_frequency reads an uneven stretch as the card does (CIV-5368)', () => {
  it('gives the range where the route reads the short end, and nothing otherwise', () => {
    const range = { low: 3, high: 5 };
    expect(unevenStretchEvery(headwayEvery(3), range)).toBe(frequencyText(3, 5, 'every', { settledRule: UNEVEN_SHARED_RANGE_RULE }));
    expect(unevenStretchEvery(headwayEvery(3), range)).not.toBe(headwayEvery(3));
    expect(unevenStretchEvery(headwayEvery(8), range)).toBeNull();
    expect(unevenStretchEvery(headwayEvery(3), undefined)).toBeNull();
  });

  it('reads the card stretch for the parts of the day a window overlaps, so a windowed call shows the range too', () => {
    expect(periodKeysInWindow(9 * 60, 15 * 60)).toEqual(['midday']);
    expect(periodKeysInWindow(15 * 60, 19 * 60)).toEqual(['pmPeak']);
    expect(periodKeysInWindow(10 * 60, 18 * 60)).toEqual(['midday', 'pmPeak']);
    expect(periodKeysInWindow(0, 3 * 60)).toEqual(['late', 'overnight']);
  });
});
