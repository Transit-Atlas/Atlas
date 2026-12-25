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
  const changed = (g: GtfsData, from: RegExp, over: Record<string, string>) => ({ ...g, frequencies: g.frequencies!.map(f => (from.test(f.trip_id) ? { ...f, ...over } : f)) }) as GtfsData;
  const untouched = (g: GtfsData) => { const r = leaveOutSaturdayEntries(g, entries); expect(r.gtfs).toBe(g); expect(r.stale).toHaveLength(1); };
  it('does nothing where Saturday\'s own service no longer runs through the hours it would take out', () => {
    untouched(changed(feed(), /TL-82[89]/, { start_time: '22:00:00' })); // its day moved to TL-31
    untouched(changed(feed(), /TL-82[89]/, { end_time: '21:00:00' }));
    untouched(changed(changed(feed(), /TL-828/, { end_time: '10:00:00' }), /TL-829/, { start_time: '15:00:00' }));
    // Two entries that meet do cover it.
    expect(leaveOutSaturdayEntries(changed(changed(feed(), /TL-828/, { end_time: '12:00:00' }), /TL-829/, { start_time: '12:00:00' }), entries).trips).toHaveLength(3);
  });
  /** The trips running on one date: its weekday's services, with calendar_dates' changes. */
  const onDate = (g: GtfsData, date: string) => {
    const day = days[(new Date(`${date.replace(/(....)(..)(..)/, '$1-$2-$3')}T00:00:00Z`).getUTCDay() + 6) % 7];
    const on = new Set(g.calendar.filter(c => (c as unknown as Record<string, string>)[day] === '1' && c.start_date <= date && date <= c.end_date).map(c => c.service_id));
    for (const d of g.calendarDates ?? []) if (d.date === date) { if (d.exception_type === '1') on.add(d.service_id); else on.delete(d.service_id); }
    return g.trips.filter(t => on.has(t.service_id)).map(t => t.trip_id);
  };
  it('a Saturday without Saturday\'s own service keeps every bus, and other Saturdays don\'t change', () => {
    const later = feed({}, [{ service_id: 'TL-32', date: '20270109', exception_type: '2' }]);
    const r = leaveOutSaturdayEntries(later, entries);
    expect(onDate(r.gtfs, '20270109')).toEqual(onDate(later, '20270109'));
    expect(onDate(r.gtfs, '20270109')).toContain('TL-877');
    expect(onDate(r.gtfs, '20270116')).toEqual(['TL-819', 'TL-820', 'TL-828', 'TL-829', 'other']);
    expect(onDate(r.gtfs, '20270115')).toEqual(onDate(later, '20270115'));
  });
  it('once Saturday\'s own service ends, the buses come back', () => {
    const later = feed();
    later.calendar = later.calendar.map(c => (c.service_id === 'TL-32' ? { ...c, end_date: '20270131' } : c));
    const r = leaveOutSaturdayEntries(later, entries);
    expect(onDate(r.gtfs, '20270130')).not.toContain('TL-877');
    expect(onDate(r.gtfs, '20270206')).toEqual(onDate(later, '20270206'));
    expect(onDate(r.gtfs, '20270206')).toContain('TL-877');
  });
  it('keeps the after-midnight buses if they are written as 24:00', () => {
    const r = leaveOutSaturdayEntries(changed(feed(), /TL-819|TL-820/, { start_time: '24:00:00', end_time: '24:27:00' }), entries);
    expect(r.trips).toEqual(['TL-877', 'TL-878', 'TL-879']);
  });
  it('a Saturday added by date is treated the same', () => {
    const later = feed({ tl31: '0111100' }, [{ service_id: 'TL-31', date: '20270109', exception_type: '1' }]);
    const r = leaveOutSaturdayEntries(later, entries);
    expect(onDate(r.gtfs, '20270109')).toEqual(['TL-819', 'TL-820', 'TL-828', 'TL-829', 'other']);
  });
  it('keeps the service\'s own holiday dates on the entries it moves', () => {
    const r = leaveOutSaturdayEntries(feed({}, [{ service_id: 'TL-31', date: '20261225', exception_type: '2' }]), entries);
    expect(r.gtfs.calendarDates!.map(d => d.service_id)).toEqual(['TL-31', 'TL-31-not-saturday']);
  });
});
