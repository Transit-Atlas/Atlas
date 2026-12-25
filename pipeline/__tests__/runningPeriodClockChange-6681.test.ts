import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectReferenceDate } from '../transit-calendar.js';
import type { GtfsCalendar } from '../../types/gtfs.js';

// CIV-6681 (Atlas-Internal#1994): a period of exactly 28 days across the March clock change (March 14, 2027) was read as 27.96
// days, so it failed the "28 days or more" checks and the week picker passed over it. Simulated calendar.
const service = (service_id: string, weekend: boolean, start_date: string, end_date: string): GtfsCalendar => {
  const wk = weekend ? '0' : '1', we = weekend ? '1' : '0';
  return { service_id, monday: wk, tuesday: wk, wednesday: wk, thursday: wk, friday: wk, saturday: we, sunday: we, start_date, end_date };
};
const trips = [
  ...['WD-long', 'WE-long'].map(service_id => ({ trip_id: `a-${service_id}`, route_id: 'A', service_id })),
  ...['WD-new', 'WE-new'].map(service_id => ({ trip_id: `b-${service_id}`, route_id: 'B', service_id })),
] as unknown as Parameters<typeof detectReferenceDate>[2];

function referenceOn(today: string, start: string, end: string): string {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T12:00:00`) });
  return detectReferenceDate([
    service('WD-long', false, '20260901', '20270630'), service('WE-long', true, '20260901', '20270630'),
    service('WD-new', false, start, end), service('WE-new', true, start, end),
  ], [], trips)!;
}

describe('a 28-day period is 28 days across the March clock change (CIV-6681)', () => {
  afterEach(() => { vi.useRealTimers(); });
  const inside = (ref: string, start: string, end: string) => ref >= start && ref <= end;

  it('is kept as the running period, as the same period in February is', () => {
    expect(inside(referenceOn('2027-02-10', '20270201', '20270301'), '20270201', '20270301')).toBe(true);
    expect(inside(referenceOn('2027-03-10', '20270301', '20270329'), '20270301', '20270329')).toBe(true);
  });
  it('a 27-day period is still short', () => {
    expect(inside(referenceOn('2027-03-10', '20270301', '20270328'), '20270301', '20270328')).toBe(false);
  });
});
