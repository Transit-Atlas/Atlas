/**
 * CIV-4798: where the date is known (the map on Now), a Friday reads a zone's own Friday hours, so Link's Friday
 * 7–10 PM counts as running on a Friday evening; a picked Weekday stays Monday to Thursday.
 */
import { describe, expect, it } from 'vitest';
import { isFridayServiceDayIn, isOnDemandActive, isOnDemandZoneShown, onDemandHoursConfirmed, onDemandRunningState } from '../onDemandAvailability';

const link = { Weekday: [{ startHour: 7, endHour: 19 }], Friday: [{ startHour: 7, endHour: 22 }], Saturday: [{ startHour: 10, endHour: 22 }] };
const moonlight = { Friday: [{ startHour: 22.5, endHour: 26 }], Saturday: [{ startHour: 22.5, endHour: 26 }] };

describe('Friday hours where the date is known (CIV-4798)', () => {
  it('a Friday-only evening window counts on a Friday, never on a picked Weekday', () => {
    expect(isOnDemandActive(link, 'Weekday', 'evening', true)).toBe(true);
    expect(isOnDemandActive(link, 'Weekday', 'evening')).toBe(false);
    expect(onDemandRunningState(moonlight, 'Weekday', 'late', true)).toBe('running');
    expect(onDemandRunningState(moonlight, 'Weekday', 'late')).toBe('unknown');
  });

  it('Saturday and Sunday read their own hours whatever the flag', () => {
    expect(isOnDemandActive(link, 'Saturday', 'evening', true)).toBe(isOnDemandActive(link, 'Saturday', 'evening'));
  });

  it('the map filter and the hours-confirmed flag follow it', () => {
    const service = { features: [], availability: link };
    expect(isOnDemandZoneShown(service, undefined, 'Weekday', 'evening', undefined, true)).toBe(true);
    expect(isOnDemandZoneShown(service, undefined, 'Weekday', 'evening')).toBe(false);
    const moon = { features: [], availability: moonlight };
    expect(onDemandHoursConfirmed(moon, [], 'Weekday', true)).toBe(true);
    expect(onDemandHoursConfirmed(moon, [], 'Weekday')).toBe(false);
  });

  it("Friday's service day runs from 6 AM Friday to before 6 AM Saturday, in the agency's time zone", () => {
    // 2026-12-11 is a Friday.
    expect(isFridayServiceDayIn('America/Los_Angeles', new Date('2026-12-11T20:00:00-08:00'))).toBe(true);
    expect(isFridayServiceDayIn('America/Los_Angeles', new Date('2026-12-12T01:30:00-08:00'))).toBe(true);
    expect(isFridayServiceDayIn('America/Los_Angeles', new Date('2026-12-11T05:30:00-08:00'))).toBe(false);
    expect(isFridayServiceDayIn('America/Los_Angeles', new Date('2026-12-12T07:00:00-08:00'))).toBe(false);
    // 8 PM Friday in Los Angeles is already Saturday 4 AM in Toronto, still Friday's service day there.
    expect(isFridayServiceDayIn('America/Toronto', new Date('2026-12-11T20:00:00-08:00'))).toBe(true);
  });
});
