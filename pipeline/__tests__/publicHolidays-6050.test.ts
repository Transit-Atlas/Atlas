// CIV-6050: the one public-holiday list, by the agency's own province or state.
import { describe, expect, it } from 'vitest';
import { isHolidayWeekday, isPublicHoliday } from '../serviceDays.js';

const all = (dates: string[], region: string, expected: boolean) => {
  for (const d of dates) expect(isPublicHoliday(d, region), `${d} ${region}`).toBe(expected);
};

describe('isPublicHoliday', () => {
  it('has Good Friday across Canada and Easter Monday only in Quebec', () => {
    all(['20260403', '20270326', '20280414'], 'Ontario', true);
    all(['20260406', '20270329'], 'Ontario', false);
    all(['20260406', '20270329'], 'Quebec', true);
    all(['20260403'], 'California', false);
  });
  it('follows the province or state', () => {
    all(['20270215'], 'Ontario', true);
    all(['20270215'], 'Quebec', false);
    all(['20270624'], 'Quebec', true);
    all(['20270624'], 'Ontario', false);
    all(['20271111'], 'Alberta', true);
    all(['20271111'], 'Ontario', false);
    all(['20270419'], 'Massachusetts', true);
    all(['20270419'], 'Washington', false);
  });
  it('keeps each country to its own', () => {
    all(['20261126', '20270704'], 'Washington', true);
    all(['20261126', '20270704'], 'Ontario', false);
    all(['20270701', '20261226'], 'Ontario', true);
    all(['20270701', '20261226'], 'Washington', false);
    all(['20261225', '20270101'], 'Ontario', true);
  });
  it('Christmas Eve and New Year\'s Eve are not holidays', () => all(['20261224', '20261231'], 'Ontario', false));
});

describe('isHolidayWeekday', () => {
  it('adds the weekday a weekend holiday is kept on', () => {
    // July 4, 2027 is a Sunday; December 25, 2027 a Saturday.
    expect(isHolidayWeekday('20270705', 'Washington')).toBe(true);
    expect(isHolidayWeekday('20270706', 'Washington')).toBe(false);
    expect(isHolidayWeekday('20261225', 'Ontario')).toBe(true);
  });
});
