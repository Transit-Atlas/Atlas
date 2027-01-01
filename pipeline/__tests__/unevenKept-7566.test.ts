import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../../shared/config';
import type { StopBranch } from '../../shared/stopRowFigures';
import { testStopRows, type UnevenMarks } from '../../shared/unevenStopRows';
import { packUneven, unevenAt } from '../../shared/unevenStops';
import { attachStopEdges, extractStopEdges } from '../../shared/stopEdges';
import { processGtfsBuffer } from '../process-core';
import { nightBuses, unevenPeriods, withLeavingHours } from '../unevenStops';

// CIV-7566 (Strategy, 2026-12-30): "Where a stop card line of four or more buses comes unevenly and no range can be shown, it keeps today's number if its
// longest wait isn't a long one beside that number. Otherwise it gives its trips and hours." Real NJ Transit buses, week of December 28, 2026.
const at = (times: string) => times.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });

type Line = [name: string, today: number, longest: number, buses: string, period: PeriodKey];
const KEEPS: Line[] = [
  ['128 to New York at 3108, weekday 6–9 AM', 2, 7, '6:03 6:10 6:14 6:16 6:19 6:25 6:31 6:34 6:37 6:40 6:45 6:48 6:50 6:53 6:55 6:58 7:00 7:03 7:06 7:09 7:12 7:15 7:17 7:19 7:21 7:23 7:25 7:27 7:29 7:31 7:33 7:34 7:35 7:37 7:39 7:41 7:42 7:43 7:45 7:47 7:49 7:50 7:51 7:53 7:55 7:56 7:57 7:59 8:01 8:02 8:03 8:05 8:06 8:07 8:09 8:10 8:11 8:13 8:14 8:15 8:17 8:18 8:19 8:21 8:22 8:23 8:25 8:26 8:27 8:29 8:30 8:31 8:33 8:34 8:35 8:37 8:38 8:39 8:41 8:42 8:43 8:45 8:46 8:47 8:49 8:51 8:53 8:55 8:57 8:59', 'amPeak'],
  ['87 to Hoboken via Journal Sq at 2645, weekday 6–9 AM', 8, 12, '6:00 6:06 6:18 6:26 6:38 6:42 6:46 6:54 7:02 7:10 7:18 7:30 7:34 7:41 7:44 7:48 7:52 8:00 8:04 8:08 8:16 8:20 8:24 8:32 8:40 8:44 8:56', 'amPeak'],
  ['1 to Penn Station at 27678, weekday 6–9 AM', 28, 29, '6:29 6:38 7:07 7:16 7:24 7:27 7:40 8:08 8:30 8:48', 'amPeak'],
  ['31 to Vailsburg Dover St at 2253, weekday 9 AM to 3 PM', 60, 60, '9:08 9:21 9:48 10:02 11:02 12:02 13:02 13:44 13:56 14:08 14:20 14:44 14:52', 'midday'],
  ['Northeast Corridor to New York at 37953, Saturday 9 AM to 3 PM', 47, 50, '9:04 9:21 10:08 10:18 11:06 11:19 12:06 12:18 13:08 13:18 14:04 14:18', 'midday'],
];
const TRIPS: Line[] = [
  ['126 to New York via Clinton at 3123, weekday 6–9 AM', 2, 16, '6:06 6:22 6:32 6:38 6:41 6:46 6:50 6:56 7:04 7:08 7:14 7:19 7:22 7:24 7:28 7:29 7:32 7:34 7:37 7:41 7:44 7:46 7:49 7:50 7:52 7:54 7:57 7:58 8:01 8:02 8:04 8:06 8:07 8:09 8:11 8:12 8:14 8:16 8:18 8:19 8:21 8:22 8:23 8:25 8:25 8:25 8:26 8:27 8:28 8:30 8:30 8:32 8:34 8:36 8:37 8:38 8:40 8:42 8:43 8:47 8:49 8:52 8:56', 'amPeak'],
  ['111 to Jersey Gardens Mall at 3176, weekday 9 AM to 3 PM', 15, 100, '9:30 9:45 10:05 10:15 10:35 10:45 10:55 11:10 11:40 11:55 12:10 13:50', 'midday'],
];

const tested = (today: number, period: PeriodKey, marks: UnevenMarks['marks']) => {
  const row = { rKey: '1', headsign: 'A', directionId: 0, service: { value: today, byPeriod: { [period]: today } }, rowHeadway: today, marks } as unknown as StopBranch & UnevenMarks;
  testStopRows([row], period);
  return row.uneven;
};

describe('a stop card line that comes unevenly with no range to show (CIV-7566)', () => {
  it.each(KEEPS)('%s keeps its number', (_, today, longest, times, period) => {
    const marks = unevenPeriods(at(times), [{ [period]: today }]);
    // Uneven by the shared test, so only this rule keeps the number.
    expect(marks[period]).toMatchObject({ longest });
    expect(tested(today, period, { own: marks })).toBeUndefined();
  });

  it.each(TRIPS)('%s gives its trips: its longest wait is a long one', (_, today, longest, times, period) => {
    const marks = unevenPeriods(at(times), [{ [period]: today }]);
    expect(marks[period]).toMatchObject({ longest });
    expect(tested(today, period, { own: marks })).toBe('no number');
  });

  it('three buses still give their trips, however close their waits', () => {
    expect(tested(28, 'amPeak', { own: { amPeak: { low: 0, longest: 29 } } })).toBe('no number');
  });

  it('a range that can be shown is still shown', () => {
    expect(tested(14, 'amPeak', { own: { amPeak: { low: 13, longest: 21 } } })).toEqual({ low: 14, longest: 21 });
  });
});

// The row's hours are read at its measuring stop, where the same buses can come in another hour.
describe('the hours of a line that gives its trips are its own buses\u2019 at this stop (CIV-7566)', () => {
  /** The line's words, from the marks as the stop-times file holds them. */
  const words = (times: string, today: number, period: PeriodKey, said: string, every?: string) => {
    const own = at(times), all = every ? at(every) : [], marks = withLeavingHours(unevenPeriods(own, [{ [period]: today }], all), own, all);
    const saved = unevenAt(packUneven({ s: { own: marks } }, ['r', 's']), ['r', 's'], ['s'])!.s;
    const row = { rKey: '1', headsign: 'A', directionId: 0, service: { value: today, byPeriod: { [period]: today } }, rowHeadway: today, tripsText: said, marks: saved } as unknown as StopBranch & UnevenMarks;
    testStopRows([row], period);
    return row.uneven === 'no number' ? row.tripsText!.replace(/[\u2060\u00a0]/g, ' ') : row.uneven;
  };

  it('Newark Light Rail to Branch Brook Park at 6900, weekday 9 AM to 3 PM, names its 2:59 PM train', () => {
    expect(words('9:00 9:15 9:20 14:59', 15, 'midday', '4 trips from 9 – 10 AM')).toBe('4 trips from 9 – 10 AM and 2 – 3 PM');
  });

  it('three buses too, on NJ Transit 71 at 28662, weekday 6–9 AM', () => {
    expect(words('6:20 6:41 8:48', 74, 'amPeak', '3 trips from 6 – 8 AM')).toBe('3 trips from 6 – 7 AM and 8 – 9 AM');
  });

  it('after midnight', () => {
    // A date's own 1:50 is the night before's: its evening and the next morning's 1:50 make the night (nightBuses).
    expect(nightBuses(at('1:20 23:10 23:20'), at('25:50'))).toEqual(at('23:10 23:20 25:50'));
    expect(words('23:10 23:20 25:50', 80, 'late', '3 trips from 11 PM – 12 AM')).toBe('3 trips from 11 PM – 12 AM and 1 – 2 AM');
  });

  it('keeps the count, and words with no count', () => {
    expect(words('9:00 9:15 9:20 14:59', 15, 'midday', '3 trips from 9 – 10 AM')).toBe('3 trips from 9 – 10 AM and 2 – 3 PM');
    expect(words('9:00 9:15 9:20 14:59', 15, 'midday', 'Irregular')).toBe('Irregular');
  });

  it('only where its buses here are as many as its trips; with fewer, the line keeps its number', () => {
    // NJ Transit 167 to New York is two routes in the timetable, and one has 3 of the 9 buses at 1401, weekday midday.
    expect(words('10:40 11:20 14:40', 120, 'midday', '9 trips from 10 AM – 3 PM')).toBeUndefined();
    expect(words('10:40 11:20 14:40', 120, 'midday', '4 trips from 10 AM – 3 PM')).toBeUndefined();
    expect(words('10:40 11:20 14:40', 120, 'midday', '3 trips from 10 AM – 3 PM')).toBe('3 trips from 10 AM – 12 PM and 2 – 3 PM');
    // Two buses in one minute are two of the trips.
    expect(words('10:40 11:20 14:40', 120, 'midday', '4 trips from 10 AM – 3 PM', '10:40 11:20 11:20 14:40')).toBe('4 trips from 10 AM – 12 PM and 2 – 3 PM');
  });

  it('CTA 28 to Lake Park at 5317, weekday 3–7 PM, and the Purple Line to Linden at 30385, weekday midday, keep their waits (Strategy, 2027-01-01)', () => {
    const cta28 = '15:05 15:18 15:31 15:42 15:56 17:51 18:04 18:17 18:31 18:46', purple = '9:05 9:15 9:25 9:35 14:34 14:44 14:54';
    expect(words(cta28, 14, 'pmPeak', '11 trips from 3 – 5 PM and 6 – 7 PM')).toBeUndefined();
    expect(words(purple, 10, 'midday', '31 trips from 9 – 10 AM and 11 AM – 3 PM')).toBeUndefined();
    // With the count that leaves, each says its trips, in the hours they leave.
    expect(words(cta28, 14, 'pmPeak', '10 trips from 3 – 5 PM and 6 – 7 PM')).toBe('10 trips from 3 – 4 PM and 5 – 7 PM');
    expect(words(purple, 10, 'midday', '7 trips from 9 – 10 AM and 11 AM – 3 PM')).toBe('7 trips from 9 – 10 AM and 2 – 3 PM');
  });

  it('a mark that gives a range holds no hours', () => {
    const own = at('6:09 6:32 6:52 7:12 7:32 7:38 7:48 7:52 8:07 8:22 8:24 8:31 8:35 8:37 8:52');
    expect(withLeavingHours(unevenPeriods(own, [{ amPeak: 13 }]), own).amPeak).toEqual({ low: 13, longest: 23 });
  });

  it('the build saves them for the stop, not the row', async () => {
    const zip = new JSZip(), hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
    const starts = at('8:20 8:40 9:05 9:20 13:50 15:30 16:30 17:30'), trips: string[] = [], times: string[] = [];
    starts.forEach(m => { trips.push(`r,day,t${m},Terminal,0,sh`); ['a', 'b', 'c'].forEach((stop, i) => times.push(`t${m},${hhmm(m + i * 25)},${hhmm(m + i * 25)},${stop},${i + 1}`)); });
    zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\nx,X,http://x.example,America/Chicago\n');
    zip.file('routes.txt', 'route_id,agency_id,route_short_name,route_long_name,route_type\nr,x,49,Western,3\n');
    zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\na,A,41.80,-87.68\nb,B,41.82,-87.68\nc,C,41.84,-87.68\n');
    zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh,41.80,-87.68,1\nsh,41.82,-87.68,2\nsh,41.84,-87.68,3\n');
    zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nday,1,1,1,1,1,0,0,20261201,20270228\n');
    zip.file('trips.txt', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', ...trips].join('\n'));
    zip.file('stop_times.txt', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...times].join('\n'));
    const { geojson } = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'x' });
    const features = JSON.parse(geojson).features, file = extractStopEdges(features);
    const hoursAt = (stop: string) => (attachStopEdges(features as Array<{ properties: Record<string, any> }>, file, [stop]).find(f => f.properties.day === 'Weekday' && f.properties.stopUneven)?.properties.stopUneven[stop].own.midday.hours);
    // From b the buses leave 25 minutes later: 9:05, 9:30, 9:45 and 2:15, where a has 9:05, 9:20 and 1:50.
    expect([hoursAt('a'), hoursAt('b')]).toEqual([[9, 13], [9, 14]]);
  }, 60_000);
});
