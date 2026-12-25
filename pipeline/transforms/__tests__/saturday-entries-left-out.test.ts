import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../../types/gtfs';
import { leaveOutSaturdayEntries } from '../saturday-entries-left-out';
import duke from '../../../config/agencies/duke.json';

const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const cal = (service_id: string, on: string) => ({ service_id, ...Object.fromEntries(days.map((d, i) => [d, on[i]])), start_date: '20250811', end_date: '20501230' });
const every = (trip_id: string, start_time: string, end_time: string, headway_secs: string) => ({ trip_id, start_time, end_time, headway_secs });
const trip = (trip_id: string, service_id: string, route_id = 'TL-3') => ({ trip_id, route_id, service_id });

// C1 as Duke's feed of December 2026 has it, with two of TL-31's six after-midnight trips.
const feed = (over: Partial<Record<'tl31' | 'tl32', string>> = {}, dates?: unknown[]) => ({
  calendar: [cal('TL-30', '1111100'), cal('TL-31', over.tl31 ?? '0111110'), cal('TL-32', over.tl32 ?? '0000010')],
  ...(dates ? { calendarDates: dates } : {}),
  trips: [trip('TL-798', 'TL-30'), trip('TL-819', 'TL-31'), trip('TL-820', 'TL-31'), trip('TL-877', 'TL-31'), trip('TL-878', 'TL-31'), trip('TL-879', 'TL-31'),
    trip('TL-828', 'TL-32'), trip('TL-829', 'TL-32'), trip('other', 'TL-31', 'TL-9')],
  frequencies: [every('TL-798', '06:30:00', '23:59:00', '1029'), every('TL-819', '00:00:00', '00:27:00', '171'), every('TL-820', '00:00:00', '00:27:00', '171'),
    ...['TL-877', 'TL-878', 'TL-879'].map(id => every(id, '6:50:00', '22:20:00', '343')),
    every('TL-828', '07:00:00', '23:59:00', '514'), every('TL-829', '07:00:00', '23:59:00', '514'), every('other', '07:00:00', '20:55:00', '1187')],
}) as unknown as GtfsData;
const running = (g: GtfsData, day: string) => g.trips.filter(t => g.calendar.some(c => c.service_id === t.service_id && (c as unknown as Record<string, string>)[day] === '1')).map(t => t.trip_id);
const entries = duke.saturdayEntriesLeftOut;

describe('leaveOutSaturdayEntries (CIV-5430)', () => {
  it('takes TL-31\'s three daytime entries off Saturday, and keeps its buses just after midnight', () => {
    const r = leaveOutSaturdayEntries(feed(), entries);
    expect(r.trips).toEqual(['TL-877', 'TL-878', 'TL-879']);
    expect(r.stale).toEqual([]);
    expect(running(r.gtfs, 'saturday')).toEqual(['TL-819', 'TL-820', 'TL-828', 'TL-829', 'other']);
  });
  it('leaves every other day as published', () => {
    const r = leaveOutSaturdayEntries(feed(), entries);
    for (const day of days.filter(d => d !== 'saturday')) expect(running(r.gtfs, day), day).toEqual(running(feed(), day));
  });
  it('does nothing once the feed takes TL-31 off Saturday, or no longer has TL-32 then', () => {
    for (const later of [feed({ tl31: '0111100' }), feed({ tl32: '0000000' })]) {
      const r = leaveOutSaturdayEntries(later, entries);
      expect(r.gtfs).toBe(later);
      expect(r.stale).toHaveLength(1);
    }
  });
  it('does nothing where Saturday\'s own service keeps only buses after midnight, so Saturday never loses its day', () => {
    const later = feed();
    later.frequencies = later.frequencies!.map(f => (/TL-82[89]/.test(f.trip_id) ? { ...f, start_time: '00:00:00', end_time: '00:30:00' } : f));
    const r = leaveOutSaturdayEntries(later, entries);
    expect(r.gtfs).toBe(later);
    expect(r.stale).toHaveLength(1);
  });
  it('keeps the service\'s own holiday dates on the entries it moves', () => {
    const r = leaveOutSaturdayEntries(feed({}, [{ service_id: 'TL-31', date: '20261225', exception_type: '2' }]), entries);
    expect(r.gtfs.calendarDates!.map(d => d.service_id)).toEqual(['TL-31', 'TL-31-not-saturday']);
  });
});
