/** CIV-5585: the trip-match rule's clause is worded from the swap check's own limits, with the same text as before. */
import { describe, expect, it } from 'vitest';
import { TRIP_MATCH_RULE } from '../liveGlossary';

describe('the trip-match rule clause (CIV-5585)', () => {
  it('reads as before', () => {
    expect(TRIP_MATCH_RULE).toBe('; a trip 15+ minutes off its own slot counts as another trip that fits within 3 minutes at most stops, or else is left out');
  });
});
