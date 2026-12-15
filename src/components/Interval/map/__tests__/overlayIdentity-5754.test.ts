import { describe, expect, it } from 'vitest';
import { sameFrequencySegmentOverlay } from '../useRouteOverlays';
import type { FrequencySegmentOverlay } from '../../../../../shared/frequencySegments';

const empty = (): FrequencySegmentOverlay => ({ segments: [], partialMatches: [], sharedStretchRoutes: [] });

describe('CIV-5754: the frequency overlay keeps its identity when its contents are unchanged', () => {
  it('treats two rebuilt empty overlays as the same', () => {
    expect(sameFrequencySegmentOverlay(empty(), empty())).toBe(true);
  });

  it('sees a change in the partial matches', () => {
    const a = empty();
    const b = { ...empty(), partialMatches: [{ agencySlug: 'ttc', routeKey: '504' }] } as unknown as FrequencySegmentOverlay;
    expect(sameFrequencySegmentOverlay(a, b)).toBe(false);
  });

  it('sees a change inside a segment with the same counts', () => {
    const seg = (x: number) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [x, 1]] } });
    const a = { ...empty(), segments: [seg(1)] } as unknown as FrequencySegmentOverlay;
    const b = { ...empty(), segments: [seg(2)] } as unknown as FrequencySegmentOverlay;
    expect(sameFrequencySegmentOverlay(a, b)).toBe(false);
    expect(sameFrequencySegmentOverlay(a, { ...empty(), segments: [seg(1)] } as unknown as FrequencySegmentOverlay)).toBe(true);
  });
});
