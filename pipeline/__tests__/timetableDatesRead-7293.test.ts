// CIV-7293: the timetable index says which real date each day type was read on, so an answer never names a Saturday Atlas didn't read.
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { mergeTimetables, splitTimetable, type Timetable } from '../../shared/timetable';

/** One route on weekdays, and on Saturdays too when asked, in a file covering start to end. */
async function timetable(start: string, end: string, { saturdays = false, options = {} as object } = {}): Promise<Timetable> {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,A,http://a.example,America/Toronto\n');
  zip.file('routes.txt', 'route_id,agency_id,route_short_name,route_long_name,route_type\nr1,a,1,One,3\n');
  zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\ns1,First,44.10,-77.50\ns2,Second,44.12,-77.50\ns3,Third,44.14,-77.50\n');
  zip.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,${start},${end}\nsat,0,0,0,0,0,1,0,${start},${end}\n`);
  const trips: string[] = [], times: string[] = [];
  for (const service of saturdays ? ['wk', 'sat'] : ['wk']) {
    for (let hour = 7; hour < 19; hour++) {
      const id = `${service}${hour}`, at = (m: number) => `${String(hour).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
      trips.push(`r1,${service},${id},0,Third,sh`);
      ['s1', 's2', 's3'].forEach((s, i) => times.push(`${id},${at(i * 5)},${at(i * 5)},${s},${i + 1}`));
    }
  }
  zip.file('trips.txt', `route_id,service_id,trip_id,direction_id,trip_headsign,shape_id\n${trips.join('\n')}\n`);
  zip.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${times.join('\n')}\n`);
  zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh,44.10,-77.50,1\nsh,44.12,-77.50,2\nsh,44.14,-77.50,3\n');
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  const result = await processGtfsBuffer(buf, undefined, { slug: 'test', riderWeek: true, runningWeek: true, region: 'Ontario', serviceAnchor: '20261221', ...options });
  return JSON.parse(result.timetableJson) as Timetable;
}

describe('the dates a timetable was read on (CIV-7293)', () => {
  it('are the week\'s own, kept in the published index, for a day with trips and for one with none', async () => {
    const t = await timetable('20261101', '20270430');
    expect(t.days.Saturday).toBeNull();
    expect(t.datesRead).toEqual([{ Weekday: expect.stringMatching(/^2026122[1-4]$/), Saturday: '20261226', Sunday: '20261227' }]);
    expect(splitTimetable(t).index.datesRead).toEqual(t.datesRead);
  });

  it('give the other week\'s date for a day read from one', async () => {
    const t = await timetable('20261101', '20261225', { saturdays: true });
    expect(t.days.Saturday).toBe('Saturday');
    expect(t.datesRead![0].Saturday).toBe('20261219');
  });

  it('are null for a day the file has no date of', async () => {
    const t = await timetable('20261221', '20261224');
    expect(t.days.Saturday).toBeNull();
    expect(t.datesRead![0]).toMatchObject({ Saturday: null, Sunday: null });
  });

  it('only add the field: every other part of the timetable is what it was without it', async () => {
    const { datesRead, ...rest } = await timetable('20261101', '20270430', { saturdays: true });
    expect(datesRead).toBeDefined();
    const old = await timetable('20261101', '20270430', { saturdays: true, options: { riderWeek: false, runningWeek: false, referenceDate: rest.referenceDate } });
    expect(old).toEqual(rest);
    expect(splitTimetable(old).index).not.toHaveProperty('datesRead');
  });

  it('stay each feed\'s own when a second feed is merged in, and are left out when one feed has none', async () => {
    const main = await timetable('20261101', '20270430');
    const rail = { ...main, routes: [['rail', 'Red']] as Timetable['routes'], datesRead: [{ Weekday: '20261222', Saturday: null, Sunday: null }] };
    const merged = mergeTimetables(main, rail);
    expect(merged.routeFeeds).toEqual([0, 1]);
    expect(merged.datesRead).toEqual([main.datesRead![0], rail.datesRead[0]]);
    expect(main.datesRead).toHaveLength(1);
    expect(mergeTimetables(main, { ...rail, datesRead: undefined })).not.toHaveProperty('datesRead');
  });
});
