import { describe, expect, it } from 'vitest';
import { PLANNERS_COPY } from '../../../shared/noticeCopy';
import { joinList } from '../../../shared/overflowText';

// CIV-1814 item 61: the Planners cards build the grade list and the days from the shared sources; the words stay as Ryan has them.
describe('Planners cards read the shared grades and days', () => {
  it('frequency card: the shared grade list (CIV-5325 wording)', () => {
    expect(PLANNERS_COPY.cards.frequency.text).toBe('Every route is coloured by how often it comes, every 10, 15, 20, 30 or 60 min or less often. Pick a frequency to check your network against your own standard.');
  });

  // CIV-5017: the time-of-day names and hours, from TIME_PERIODS.
  it('day and time card: the shared days and time-of-day names (CIV-5325 wording)', () => {
    expect(PLANNERS_COPY.cards.dayTime.text).toBe('See weekday, Saturday and Sunday service, from AM peak to overnight, each on its own map. Any route opens an hour-by-hour chart of how often it comes.');
  });

  it('joinList joins with "or" when asked, and "and" by default', () => {
    expect(joinList(['a', 'b', 'c'], { conjunction: 'or' })).toBe('a, b or c');
    expect(joinList(['a', 'b'], { conjunction: 'or' })).toBe('a or b');
    expect(joinList(['a', 'b', 'c'])).toBe('a, b and c');
    expect(joinList(['a', 'b', 'c'], { oxford: true, conjunction: 'or' })).toBe('a, b, or c');
  });
});
