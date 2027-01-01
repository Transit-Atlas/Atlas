import { describe, expect, it } from 'vitest';
import { comparedSeasons, studioSeason } from '../studioBeforeAfter';

// CIV-2058: Studio names the two seasons when a city's comparison crosses one (Hamilton summer vs fall).
describe('studioSeason', () => {
  it('reads the season from a YYYYMMDD date', () => {
    expect(studioSeason('20260819')).toBe('summer'); // Hamilton and RTD Denver's older file
    expect(studioSeason('20261118')).toBe('fall');
    expect(studioSeason('20260422')).toBe('spring'); // Guelph's older file
    expect(studioSeason('20261221')).toBe('winter');
    expect(studioSeason('20260115')).toBe('winter');
  });
  it('gives null for a date it cannot read', () => {
    expect(studioSeason('2026-08-19')).toBeNull();
    expect(studioSeason('20261318')).toBeNull();
  });
});

describe('the seasons line (CIV-7510)', () => {
  const file = (before: string, after: string, earlierSeason?: boolean) => ({ before: { file: 'a', date: before }, after: { file: 'b', date: after }, earlierSeason });
  it('is said only where no saved file has an earlier week of that season', () => {
    expect(comparedSeasons(file('20261118', '20270106', false))).toEqual(['fall', 'winter']);
    expect(comparedSeasons(file('20261118', '20270106', true))).toBeNull();
    expect(comparedSeasons(file('20261216', '20270106', false))).toBeNull();
  });
  it('stays on a file built before the pair followed the map', () => {
    expect(comparedSeasons(file('20260422', '20261118'))).toEqual(['spring', 'fall']);
  });
});
