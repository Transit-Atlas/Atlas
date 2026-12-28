import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { listBuses } from '../card-timetable/listing';

/** CIV-7307: the listing of a route's buses. Route 4 passes stop B twice on each trip; trips start at 6:00 and 7:00. */
const time = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00`;
let zip: Buffer;
beforeAll(async () => {
  const z = new JSZip();
  z.file('routes.txt', 'route_id,route_short_name,route_long_name\nr4,4,Loop\n');
  z.file('stops.txt', 'stop_id,stop_name\nA,Depot\nB,Middle\nC,Harbour\nD,Far\n');
  z.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20261231\n');
  z.file('trips.txt', 'route_id,service_id,trip_id,direction_id,trip_headsign\nr4,wk,a,0,Loop\nr4,wk,b,0,Loop\n');
  z.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${['a', 'b'].flatMap((id, n) => ['A', 'B', 'C', 'B', 'D'].map((s, i) => `${id},${time(360 + n * 60 + i * 10)},${time(360 + n * 60 + i * 10)},${s},${i + 1}`)).join('\n')}\n`);
  zip = await z.generateAsync({ type: 'nodebuffer' });
});
const asked = { route: '4', day: 'Weekday', date: '20260601' };

describe('listing a route', () => {
  it('lists each trip, first stop to last, with the waits between starts', async () => {
    const text = await listBuses(zip, asked);
    expect(text).toContain('6:00-6:40');
    expect(text).toContain('2 trips; waits 60; typical 60, longest 60 min');
  });

  it('lists the buses at a stop named in words, within the hours, and marks a second pass', async () => {
    const text = await listBuses(zip, { ...asked, stop: 'middle', hours: '6-7', direction: '0' });
    expect(text).toContain('6:10  Loop, ends at Far\n');
    expect(text).toContain('6:30  Loop, ends at Far (a second pass by the same trip)');
    expect(text).not.toContain('7:10');
    expect(text).toContain('1 buses to board');
  });

  it('says so where the route does not run, and refuses a route that is not there', async () => {
    expect(await listBuses(zip, { ...asked, day: 'Sunday' })).toContain('No Sunday service.');
    await expect(listBuses(zip, { ...asked, route: '9' })).rejects.toThrow('No route "9"');
  });
});
