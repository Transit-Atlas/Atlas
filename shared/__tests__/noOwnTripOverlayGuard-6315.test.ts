import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-6315: a line with no trips of its own in a part of the day isn't drawn there (noOwnTripLines-6315), so the part-row
// overlay never draws its stretches either: failing the filter for that reason must not turn it into an overlay.
describe('the part-row overlay skips a line with no trips of its own in the period (CIV-6315)', () => {
  it('sharedStretchStopPass skips it by the same rule the tiles mark', () => {
    const src = readFileSync('shared/frequencySegments.ts', 'utf8');
    expect(src).toMatch(/period !== 'all' && rowHasNoOwnTrips\(p as Parameters<typeof rowHasNoOwnTrips>\[0\], period\)\) continue;/);
  });
});
