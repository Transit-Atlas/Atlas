import { describe, expect, it } from 'vitest';
import { CALENDAR_DAY_FIELDS } from '../../shared/rules/days';
import { toGtfsHour } from '../../shared/rules/periods';

/** CIV-4590, CIV-4591: two scripts now read shared values they used to retype; the shared ones give the same results. */
describe('shared day list and after-midnight hour (CIV-4590, CIV-4591)', () => {
  it('feed-watch evidence: the shared calendar day list is the one it typed, Monday first', () => {
    expect([...CALENDAR_DAY_FIELDS]).toEqual(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
  });

  it('readingParity: toGtfsHour reads every hour as its own expression did', () => {
    for (let hour = 0; hour < 30; hour++) expect(toGtfsHour(hour)).toBe(hour < 6 ? hour + 24 : hour);
  });
});
