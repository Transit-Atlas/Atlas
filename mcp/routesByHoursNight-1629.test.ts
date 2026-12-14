import { describe, expect, it } from 'vitest';
import { serviceNightClock } from './atlasData/timeWindows';
import { TIME_PERIODS, MINUTES_PER_DAY } from '../shared/rules/periods';
import { serviceClock } from './atlasData/figures';

// #1629 (CIV-5226 U6, CIV-5353 U78, CIV-5336 U6): ends_before "01:00" gave MiWay 0 routes and "02:00" SEPTA 0 of 174,
// read as 1 AM before any trip ran instead of that night's 1 AM.
describe('serviceNightClock (#1629)', () => {
  it('a cut-off after midnight and before the day starts is that night', () => {
    expect(serviceNightClock(60)).toBe(60 + MINUTES_PER_DAY);
    expect(serviceNightClock(0)).toBe(MINUTES_PER_DAY);
  });
  it('a cut-off from the day start on is unchanged', () => {
    const dayStart = TIME_PERIODS[0].startHour * 60;
    expect(serviceNightClock(dayStart)).toBe(dayStart);
    expect(serviceNightClock(22 * 60)).toBe(22 * 60);
    expect(serviceNightClock(null)).toBeNull();
  });
  it('the echo names the night reading', () => {
    expect(serviceClock(serviceNightClock(60)!)).toMatch(/after midnight/);
  });
});
