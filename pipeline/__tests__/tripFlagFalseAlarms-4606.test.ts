import { describe, expect, it } from 'vitest';
import { flagTripTimeOfDay, serviceWeekdays } from '../tripFlags';
import { patternTrips, syntheticFeed } from './tripFlagFixtures';

// CIV-4606: false alarms in the weekly feed-accuracy list (Atlas-Internal#1394).
const STOPS = ['a', 'b', 'c', 'd'];
const DAY = ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'];

describe('trips are compared within a route and its weekdays, not one service_id (W090)', () => {
  it('a feed giving each train its own weekday service_id (Metro-North) flags no ordinary trip', () => {
    const feed = syntheticFeed([...patternTrips('HUD', STOPS, DAY), ...patternTrips('HUD', STOPS, ['02:30'], 5, 'late')]);
    feed.trips = feed.trips.map((t, i) => ({ ...t, service_id: `train-${i}` }));
    const calendar = feed.trips.map(t => ({ service_id: t.service_id, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20261201', end_date: '20261231' }));
    const flags = flagTripTimeOfDay({ ...feed, calendar } as Parameters<typeof flagTripTimeOfDay>[0]);
    // With one service_id per train nothing could be compared; on shared weekdays the 2:30 AM train stands out alone.
    expect(flags.map(f => f.tripId)).toEqual(['late-1']);
  });

  it('reads weekdays from calendar.txt and from dates calendar_dates.txt adds', () => {
    const days = serviceWeekdays({
      calendar: [{ service_id: 'WK', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' }] as never,
      calendarDates: [{ service_id: 'SAT', date: '20261212', exception_type: '1' }, { service_id: 'GONE', date: '20261212', exception_type: '2' }] as never,
    });
    expect(days.get('WK')).toBe('days:1111100');
    expect(days.get('SAT')).toBe('days:0000010');
    expect(days.has('GONE')).toBe(false);
  });
});
