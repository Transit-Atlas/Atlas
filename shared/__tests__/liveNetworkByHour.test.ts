import { describe, expect, it } from 'vitest';
import { networkByHourAnswer, networkHourPlan } from '../liveNetworkByHour';

const TZ = 'America/Toronto';
// 2026-12-02 is a Wednesday. 14:00 Toronto (EST, UTC-5) is 19:00 UTC.
const wedAfternoon = Date.UTC(2026, 11, 2, 19) / 1000;

describe('networkHourPlan (CIV-3763)', () => {
  it('reads the last complete service day of the same day type: Tuesday on a Wednesday', () => {
    const plan = networkHourPlan(wedAfternoon, TZ, [5, 14, 25]);
    expect(plan.date).toBe('2026-12-01');
    expect(plan.day).toBe('Weekday');
    // Tuesday's local midnight (05:00 UTC) plus each hour and a half hour; 25 is 1:30 AM Wednesday.
    const midnight = Date.UTC(2026, 11, 1, 5) / 1000;
    expect(plan.slots).toEqual([
      { hour: 5, atSec: midnight + 5 * 3600 + 1800 },
      { hour: 14, atSec: midnight + 14 * 3600 + 1800 },
      { hour: 25, atSec: midnight + 25 * 3600 + 1800 },
    ]);
  });

  it('before 6 AM still counts as the previous service day: 3 AM Wednesday reads Monday', () => {
    expect(networkHourPlan(Date.UTC(2026, 11, 2, 8) / 1000, TZ).date).toBe('2026-11-30');
  });

  it('a Saturday reads last Saturday, a Monday reads last Friday', () => {
    expect(networkHourPlan(Date.UTC(2026, 11, 5, 19) / 1000, TZ)).toMatchObject({ date: '2026-11-28', day: 'Saturday' });
    expect(networkHourPlan(Date.UTC(2026, 11, 7, 19) / 1000, TZ)).toMatchObject({ date: '2026-12-04', day: 'Weekday' });
  });

  // Slots are half past each chart hour on the wall clock, so clock-change days read at the hour the chart
  // names. March 14 and November 7, 2027 are Toronto's spring-forward and fall-back Sundays.
  it('reads the spring-forward Sunday at its wall hours', () => {
    const plan = networkHourPlan(Date.UTC(2027, 2, 21, 19) / 1000, TZ, [5, 14, 25, 27]);
    expect(plan).toMatchObject({ date: '2027-03-14', day: 'Sunday' });
    expect(plan.slots).toEqual([
      { hour: 5, atSec: Date.UTC(2027, 2, 14, 9, 30) / 1000 },
      { hour: 14, atSec: Date.UTC(2027, 2, 14, 18, 30) / 1000 },
      { hour: 25, atSec: Date.UTC(2027, 2, 15, 5, 30) / 1000 },
      { hour: 27, atSec: Date.UTC(2027, 2, 15, 7, 30) / 1000 },
    ]);
  });

  it('reads the night before spring-forward at its wall hours, not elapsed hours', () => {
    const plan = networkHourPlan(Date.UTC(2027, 2, 20, 19) / 1000, TZ, [25, 26, 27, 28]);
    expect(plan).toMatchObject({ date: '2027-03-13', day: 'Saturday' });
    expect(plan.slots).toEqual([
      { hour: 25, atSec: Date.UTC(2027, 2, 14, 6, 30) / 1000 }, // 1:30 AM EST
      { hour: 26, atSec: Date.UTC(2027, 2, 14, 7, 30) / 1000 }, // 2:30 AM does not happen: first moment after the gap, 3:30 AM EDT
      { hour: 27, atSec: Date.UTC(2027, 2, 14, 7, 30) / 1000 },
      { hour: 28, atSec: Date.UTC(2027, 2, 14, 8, 30) / 1000 },
    ]);
  });

  it('reads the fall-back Sunday at its wall hours', () => {
    const plan = networkHourPlan(Date.UTC(2027, 10, 14, 20) / 1000, TZ, [5, 14, 25]);
    expect(plan).toMatchObject({ date: '2027-11-07', day: 'Sunday' });
    expect(plan.slots).toEqual([
      { hour: 5, atSec: Date.UTC(2027, 10, 7, 10, 30) / 1000 },
      { hour: 14, atSec: Date.UTC(2027, 10, 7, 19, 30) / 1000 },
      { hour: 25, atSec: Date.UTC(2027, 10, 8, 6, 30) / 1000 },
    ]);
  });

  it('reads the night before fall-back at its wall hours, not elapsed hours', () => {
    const plan = networkHourPlan(Date.UTC(2027, 10, 13, 20) / 1000, TZ, [25, 26, 27, 28]);
    expect(plan).toMatchObject({ date: '2027-11-06', day: 'Saturday' });
    expect(plan.slots).toEqual([
      { hour: 25, atSec: Date.UTC(2027, 10, 7, 5, 30) / 1000 }, // first 1:30 AM (EDT)
      { hour: 26, atSec: Date.UTC(2027, 10, 7, 7, 30) / 1000 },
      { hour: 27, atSec: Date.UTC(2027, 10, 7, 8, 30) / 1000 },
      { hour: 28, atSec: Date.UTC(2027, 10, 7, 9, 30) / 1000 },
    ]);
  });

  it('is unchanged in Saskatchewan, where the clocks never change', () => {
    const plan = networkHourPlan(Date.UTC(2027, 2, 21, 18) / 1000, 'America/Regina', [5, 14, 25]);
    const midnight = Date.UTC(2027, 2, 14, 6) / 1000;
    expect(plan.slots).toEqual([
      { hour: 5, atSec: midnight + 5 * 3600 + 1800 },
      { hour: 14, atSec: midnight + 14 * 3600 + 1800 },
      { hour: 25, atSec: midnight + 25 * 3600 + 1800 },
    ]);
  });
});

describe('networkByHourAnswer', () => {
  it("keeps each hour's counts from a reading taken in the half hour before the slot, and nothing else", () => {
    const plan = { date: '2026-12-01', day: 'Weekday' as const, slots: [{ hour: 14, atSec: 1000_000 }, { hour: 15, atSec: 1003_600 }, { hour: 16, atSec: 1007_200 }] };
    const snap = (capturedAt: number, network?: { onTrip: number; noTrip: number; atGarage?: number }) => ({ capturedAt, network }) as never;
    const body = networkByHourAnswer('ttc', plan, [snap(999_990, { onTrip: 1241, noTrip: 230, atGarage: 164 }), snap(1003_600 - 3600), snap(1007_100, { onTrip: 1239, noTrip: 222 })]);
    expect(body).toEqual({ agency: 'ttc', date: '2026-12-01', day: 'Weekday', hours: { 14: { onTrip: 1241, noTrip: 230, atGarage: 164 }, 16: { onTrip: 1239, noTrip: 222 } } });
  });
});
