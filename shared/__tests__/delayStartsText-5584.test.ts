/** CIV-5584: "Delay starts" is worded from the rule's numbers (HOLDS_STOPS, HOLDS_M), with the same text as before. */
import { describe, expect, it } from 'vitest';
import { DELAY_STARTS_NOTE, DELAY_STARTS_TEXT } from '../liveGlossary';

describe('delay starts wording (CIV-5584)', () => {
  it('reads as before', () => {
    expect(DELAY_STARTS_NOTE).toBe('delay added that lasts 3+ stops');
    expect(DELAY_STARTS_TEXT).toBe('is the stop where vehicles fall furthest behind and don’t catch up over the next 3 stops (about 1 km).');
  });
});
