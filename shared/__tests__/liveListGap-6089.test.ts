// CIV-6089: the route list shows one figure per route, its slower direction's, from the gaps-now answer the route
// card and the map line colouring read. Slower is the larger typical (median) gap, the figure the dot is coloured by.
import { describe, expect, it } from 'vitest';
import { slowerDirectionGap } from '../liveGapsNow';
import type { LiveRowGap } from '../liveWording';

const dir = (gap: LiveRowGap | null, directionId = 0) => ({ directionId, gap });

describe("a route's slower direction (CIV-6089)", () => {
  it('shows the direction whose vehicles are typically furthest apart', () => {
    const faster: LiveRowGap = { from: 4, longest: 9, median: 6 };
    const slower: LiveRowGap = { from: 7, longest: 12, median: 10 };
    expect(slowerDirectionGap([dir(faster), dir(slower, 1)])).toBe(slower);
    expect(slowerDirectionGap([dir(slower, 1), dir(faster)])).toBe(slower);
  });

  it('a median tie takes the longer longest gap, keeping the shown range and its dot from one direction', () => {
    const a: LiveRowGap = { from: 5, longest: 8, median: 10 };
    const b: LiveRowGap = { from: 6, longest: 20, median: 10 };
    expect(slowerDirectionGap([dir(a), dir(b, 1)])).toBe(b);
  });

  it('a direction with no reading never hides the other direction', () => {
    const only: LiveRowGap = { from: null, longest: 15, median: 15 };
    expect(slowerDirectionGap([dir(null), dir(only, 1)])).toBe(only);
    expect(slowerDirectionGap([dir(only), dir(null, 1)])).toBe(only);
  });

  it('no reading in any direction: null, so the list shows the vehicle count', () => {
    expect(slowerDirectionGap([dir(null), dir(null, 1)])).toBeNull();
    expect(slowerDirectionGap([])).toBeNull();
    expect(slowerDirectionGap(undefined)).toBeNull();
    expect(slowerDirectionGap(null)).toBeNull();
  });
});
