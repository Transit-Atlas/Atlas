import { describe, it, expect } from 'vitest';
import {
  delayMinFromDelaySec,
  epochSecOfLocalWallTime,
  explicitTripDelaySec,
  gtfsTimeToSec,
  previousServiceDayStartEpoch,
  serviceDayStartEpoch,
} from '../liveVehicleDelay';

describe('liveVehicleDelay', () => {
  it('parses GTFS times past midnight', () => {
    expect(gtfsTimeToSec('25:30:00')).toBe(25 * 3600 + 30 * 60);
  });

  it('reads explicit delay fields', () => {
    const tu = {
      stopTimeUpdate: [{ arrival: { delay: 120, time: '1000' } }],
    };
    expect(explicitTripDelaySec(tu)).toBe(120);
  });

  // CIV-3817 (#2114): Burlington and Kingston send delay 0 at the timetable's own whole-minute time for stops they don't
  // predict. That is no measurement: the card must never say "On time" from it.
  it('skips a zero delay that only repeats the timetable, and takes the next real one', () => {
    expect(explicitTripDelaySec({ stopTimeUpdate: [{ arrival: { delay: 0, time: 1_796_230_200 } }, { arrival: { delay: 95, time: 1_796_230_475 } }] })).toBe(95);
  });
  it('a trip whose only delays repeat the timetable has no delay (unknown, not on time)', () => {
    expect(explicitTripDelaySec({ stopTimeUpdate: [{ arrival: { delay: 0, time: 1_796_230_200 } }, { departure: { delay: 0 } }] })).toBeNull();
  });
  it('keeps a zero delay at a time off the whole minute, a real prediction', () => {
    expect(explicitTripDelaySec({ stopTimeUpdate: [{ arrival: { delay: 0, time: 1_796_230_217 } }] })).toBe(0);
  });

  it('rounds a delay to tenths of a minute', () => {
    expect(delayMinFromDelaySec(180)).toBe(3);
    expect(delayMinFromDelaySec(-60)).toBe(-1);
  });

  it('computes service day start in a timezone', () => {
    // 2024-01-15 15:00 UTC → morning in Toronto on same calendar day
    const start = serviceDayStartEpoch(1_705_324_800, 'America/Toronto');
    expect(start).toBeLessThan(1_705_324_800);
    expect(1_705_324_800 - start).toBeGreaterThan(0);
    expect(1_705_324_800 - start).toBeLessThan(24 * 3600);
  });

  // GTFS times count from noon minus 12 hours: on clock-change days that start sits an hour from wall
  // midnight, and asking before the change must not borrow the offset from after it (or the reverse).
  it('starts the spring-forward service day at noon minus 12 hours, asked at any hour', () => {
    const start = Date.UTC(2027, 2, 14, 4) / 1000; // 11 PM EST the night before, noon EDT minus 12 hours
    expect(serviceDayStartEpoch(Date.UTC(2027, 2, 14, 6, 30) / 1000, 'America/Toronto')).toBe(start); // 1:30 AM EST, before the jump
    expect(serviceDayStartEpoch(Date.UTC(2027, 2, 14, 19) / 1000, 'America/Toronto')).toBe(start); // afternoon EDT
  });

  it('starts the fall-back service day at noon minus 12 hours, asked at any hour', () => {
    const start = Date.UTC(2027, 10, 7, 5) / 1000; // first 1 AM EDT, noon EST minus 12 hours
    expect(serviceDayStartEpoch(Date.UTC(2027, 10, 7, 4, 30) / 1000, 'America/Toronto')).toBe(start); // 12:30 AM EDT, before the fallback
    expect(serviceDayStartEpoch(Date.UTC(2027, 10, 7, 20) / 1000, 'America/Toronto')).toBe(start); // afternoon EST
  });

  it('keeps the same start in Saskatchewan, where the clocks never change', () => {
    for (const month of [2, 10]) {
      const start = Date.UTC(2027, month, 14, 6) / 1000; // wall midnight CST (UTC-6)
      expect(serviceDayStartEpoch(Date.UTC(2027, month, 14, 18) / 1000, 'America/Regina')).toBe(start);
    }
  });

  it('is wall midnight to the second on an ordinary day', () => {
    expect(serviceDayStartEpoch(Date.UTC(2026, 11, 2, 17) / 1000, 'America/Toronto')).toBe(Date.UTC(2026, 11, 2, 5) / 1000);
  });

  it('finds the previous service day by the calendar, not by an elapsed hour', () => {
    // Fall-back morning: an hour before the Nov 7 start is still Nov 7 (12:30 AM EDT), the day before is Nov 6.
    expect(previousServiceDayStartEpoch(Date.UTC(2027, 10, 7, 5) / 1000, 'America/Toronto')).toBe(Date.UTC(2027, 10, 6, 4) / 1000);
    expect(previousServiceDayStartEpoch(Date.UTC(2027, 2, 14, 4) / 1000, 'America/Toronto')).toBe(Date.UTC(2027, 2, 13, 5) / 1000);
    expect(previousServiceDayStartEpoch(Date.UTC(2026, 11, 2, 5) / 1000, 'America/Toronto')).toBe(Date.UTC(2026, 11, 1, 5) / 1000);
  });

  it('reads a wall time in its own zone, through the gap and the repeated hour', () => {
    expect(epochSecOfLocalWallTime({ year: 2026, month: 12, day: 2, hour: 8, minute: 30 }, 'America/Toronto')).toBe(Date.UTC(2026, 11, 2, 13, 30) / 1000);
    expect(epochSecOfLocalWallTime({ year: 2026, month: 12, day: 2, hour: 8, minute: 30, second: 30 }, 'America/Toronto')).toBe(Date.UTC(2026, 11, 2, 13, 30, 30) / 1000);
    // 2:30 AM does not happen on spring-forward morning: the first moment after the gap.
    expect(epochSecOfLocalWallTime({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 }, 'America/Toronto')).toBe(Date.UTC(2027, 2, 14, 7, 30) / 1000);
    // 1:30 AM happens twice in fall: the first pass (EDT).
    expect(epochSecOfLocalWallTime({ year: 2027, month: 11, day: 7, hour: 1, minute: 30 }, 'America/Toronto')).toBe(Date.UTC(2027, 10, 7, 5, 30) / 1000);
  });
});
