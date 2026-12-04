import { describe, it, expect } from 'vitest';
import { departuresByPeriod, stretchRowWithoutOwnTrips } from './ownDepartures';

const hm = (h: number, m: number) => h * 60 + m;

describe('own departures at the stop (#2121, an agency\'s ownDeparturesAtStop)', () => {
  // RIPTA 60 to Providence via W Main Rd, weekday: its trips pass stop 1340 at 06:46, 07:46 and 08:56, but the first
  // leaves its origin before 6, so the origin count for the AM peak is 2.
  const wMain = {
    stretchRole: 'tail',
    departuresByHour: { 5: 1, 7: 1, 8: 1, 9: 1 },
    stopOwnDepartures: { '1340': departuresByPeriod([hm(6, 46), hm(7, 46), hm(8, 56)], ['amPeak']) },
  };

  it('counts trips by the period they pass the stop in', () => {
    expect(departuresByPeriod([hm(6, 46), hm(7, 46), hm(8, 56), hm(9, 5)], ['amPeak', 'midday'])).toEqual({ amPeak: 3, midday: 1 });
    expect(departuresByPeriod([hm(24, 30)], ['late'])).toEqual({ late: 1 });
  });

  it('keeps the row at a stop its own trips serve three times in the period', () => {
    expect(stretchRowWithoutOwnTrips(wMain, 'amPeak')).toBe(true);
    expect(stretchRowWithoutOwnTrips(wMain, 'amPeak', ['1340'])).toBe(false);
  });

  it('still drops a row whose own trips pass the stop fewer than three times (the floor itself is unchanged)', () => {
    const thin = { ...wMain, stopOwnDepartures: { '1340': departuresByPeriod([hm(6, 46), hm(8, 56)], ['amPeak']) } };
    expect(stretchRowWithoutOwnTrips(thin, 'amPeak', ['1340'])).toBe(true);
  });

  it('reads the origin count at a stop with no count of its own, and for agencies without the setting', () => {
    expect(stretchRowWithoutOwnTrips(wMain, 'amPeak', ['9999'])).toBe(true);
    const { stopOwnDepartures: _, ...plain } = wMain;
    expect(stretchRowWithoutOwnTrips(plain, 'amPeak', ['1340'])).toBe(true);
  });
});
