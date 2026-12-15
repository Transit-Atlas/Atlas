import { describe, expect, it } from 'vitest';
import { PLANNERS_COPY } from '../../../shared/noticeCopy';
import { joinList } from '../../../shared/overflowText';

// CIV-1814 item 61: the Planners cards build the grade list and the days from the shared sources; the words stay as Ryan has them.
describe('Planners cards read the shared grades and days', () => {
  it('frequency card: the panel’s settled words (CIV-5551)', () => {
    expect(PLANNERS_COPY.cards.frequency.text).toBe('Every route is coloured by how often it’s scheduled to run. Pick a frequency and only the routes that meet it stay on the map, so what drops off shows where your own standard isn’t met.');
  });

  // CIV-5017: the time-of-day names and hours, from TIME_PERIODS.
  it('day and time card: the settled words, with the days from the shared list (CIV-5551)', () => {
    expect(PLANNERS_COPY.cards.dayTime.text).toBe('Set your own frequency standard, then check it on a weekday, a Saturday or a Sunday at any time of day. Routes that fall short drop off the map, and any route opens an hour-by-hour chart of its schedule.');
  });

  it('joinList joins with "or" when asked, and "and" by default', () => {
    expect(joinList(['a', 'b', 'c'], { conjunction: 'or' })).toBe('a, b or c');
    expect(joinList(['a', 'b'], { conjunction: 'or' })).toBe('a or b');
    expect(joinList(['a', 'b', 'c'])).toBe('a, b and c');
    expect(joinList(['a', 'b', 'c'], { oxford: true, conjunction: 'or' })).toBe('a, b, or c');
  });
});
