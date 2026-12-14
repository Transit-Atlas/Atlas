import { describe, it, expect } from 'vitest';
import {
  delayMinFromDelaySec,
  explicitTripDelaySec,
  gtfsTimeToSec,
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
});
