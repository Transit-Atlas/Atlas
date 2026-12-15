// CIV-6050: the one public-holiday list, shared by the week picker and the release gate (CIV-6064).
import { describe, expect, it } from 'vitest';
import { isPublicHoliday, neverUsual } from '../serviceDays.js';

describe('isPublicHoliday', () => {
  it('knows the holidays of both countries when no country is given', () => {
    for (const d of ['20261225', '20270101', '20261226', '20270701', '20270704', '20270906', '20270118', '20270215', '20270524', '20270531', '20261012', '20261126']) expect(isPublicHoliday(d), d).toBe(true);
    for (const d of ['20261224', '20261127', '20261013', '20270119', '20270702', '20270907', '20270222']) expect(isPublicHoliday(d), d).toBe(false);
  });

  it('keeps each country to its own', () => {
    expect(isPublicHoliday('20261126', 'Canada')).toBe(false);
    expect(isPublicHoliday('20261126', 'United States')).toBe(true);
    expect(isPublicHoliday('20270701', 'United States')).toBe(false);
    expect(isPublicHoliday('20261226', 'United States')).toBe(false);
    expect(isPublicHoliday('20261226', 'Canada')).toBe(true);
    expect(isPublicHoliday('20261225', 'Canada')).toBe(true);
  });
});

describe('neverUsual', () => {
  it('also covers the whole Christmas, New Year and US Thanksgiving weeks', () => {
    for (const d of ['20261221', '20261223', '20261227', '20261228', '20270103', '20261123', '20261125', '20261127']) expect(neverUsual(d), d).toBe(true);
    for (const d of ['20261218', '20261220', '20270104', '20261120', '20261130', '20261013']) expect(neverUsual(d), d).toBe(false);
  });
});
