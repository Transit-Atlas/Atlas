import { describe, expect, it } from 'vitest';
import { dayInSentence, dayPlural } from '../dayTypes';
import { dayRunLabel, routeWeekdayDays, weekdayOnlyLabel } from '../rules/days';
import { noServiceOnDayNotice } from '../noticeCopy';
import { frequentRuleText } from '../researchRules';

// CIV-1569: day names inside sentences come from dayPlural / dayInSentence in shared/dayTypes.ts.
// The check that nothing builds this by hand is in src/content/__tests__/styleGuard.test.ts (CIV-1578).
describe('day names in sentences (CIV-1569)', () => {
  it('"on" takes the plural; weekday is lower case, Saturday and Sunday keep their capital', () => {
    expect(dayPlural('Weekday')).toBe('weekdays');
    expect(dayPlural('Saturday')).toBe('Saturdays');
    expect(dayPlural('Sunday')).toBe('Sundays');
    expect(dayInSentence('Weekday')).toBe('weekday');
    expect(dayInSentence('Saturday')).toBe('Saturday');
  });

  // #710: part-week routes name their weekdays in the same run form as the on-demand hours.
  it('day runs read as ranges and singles, Monday first', () => {
    expect(dayRunLabel(['Thursday', 'Friday'])).toBe('Thu–Fri');
    expect(dayRunLabel(['Friday', 'Wednesday', 'Thursday'])).toBe('Wed–Fri');
    expect(dayRunLabel(['Monday', 'Wednesday'])).toBe('Mon, Wed');
    expect(dayRunLabel(['Monday', 'Tuesday', 'Thursday', 'Friday'])).toBe('Mon–Tue, Thu–Fri');
    expect(dayRunLabel(['Friday'])).toBe('Fri');
    expect(dayRunLabel([])).toBe('');
    expect(weekdayOnlyLabel(['Thursday', 'Friday'])).toBe('Thu–Fri only');
  });

  it('a route its weekdays come from the union of its rows, below five', () => {
    expect(routeWeekdayDays([{ weekdayDays: ['Thursday', 'Friday'] }, { weekdayDays: ['Friday'] }])).toEqual(['Thursday', 'Friday']);
    expect(routeWeekdayDays([{}])).toBeUndefined();
    expect(routeWeekdayDays([{ weekdayDays: ['Monday', 'Tuesday'] }, { weekdayDays: ['Wednesday', 'Thursday', 'Friday'] }])).toBeUndefined();
  });

  it('every sentence uses the same words', () => {
    expect(noServiceOnDayNotice('route', 'Saturday')).toContain('on Saturdays');
    expect(frequentRuleText({ frequency: 15, window: 'daytime', days: ['Weekday', 'Sunday'] } as Parameters<typeof frequentRuleText>[0])).toContain('on weekdays and Sundays');
  });
});
