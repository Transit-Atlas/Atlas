import { describe, expect, it } from 'vitest';
import { shownMeets } from './atlasData';

// #1952 (CIV-4390): routes_at_frequency counts a route only where its shown figure meets the figure asked.
describe('shownMeets', () => {
  it('is false for Irregular, no service, a trip count or a slower figure', () => {
    expect(shownMeets('Irregular', 10)).toBe(false);
    expect(shownMeets('no service', 15)).toBe(false);
    expect(shownMeets('3 trips', 60)).toBe(false);
    expect(shownMeets('every 18 min from 3:42 PM', 15)).toBe(false);
    expect(shownMeets(null, 15)).toBe(false);
  });
  it('is true at or under the figure, a range by its busiest end', () => {
    expect(shownMeets('every 10 min', 10)).toBe(true);
    expect(shownMeets('every 5–16 min', 15)).toBe(true);
    expect(shownMeets('every 12 min until 9:40 PM', 15)).toBe(true);
  });
});
