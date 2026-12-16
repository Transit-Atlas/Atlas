// CIV-6311 (Atlas-Internal#1911): GRT's ION light rail is in a timetable of its own, which Live's analysis never read, so ION's trips matched
// nothing and GRT never built.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveAgencyConfig } from '../../shared/liveAgencyConfig';
import { joinTimetable } from '../live/joinTimetables';
import { loadLiveAgencyConfig } from '../live/live-agency-config';
import { readCsv, readCsvByLine } from '../live/live-agency-summary';
import { tripsTxtIds } from '../live/live-gtfs-for-date';
import { cutStopTimesByRoute, stopTimesFileFor } from '../live/stopTimesByRoute';
import { splitSnapshot } from '../live/live-fetch-archive';
import { mostDates } from '../live/live-gtfs-for-window';
import { readFeedCoverage } from '../live/live-gtfs-feeds';

let root: string, main: string, ion: string;
const put = (dir: string, files: Record<string, string>) => { mkdirSync(dir, { recursive: true }); for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text); };
const rows = (file: string) => readCsv(readFileSync(join(main, file), 'utf8'));
const coverage = (dir: string) => { const { start, end } = readFeedCoverage(dir, p => readCsv(readFileSync(p, 'utf8'))); return { start, end }; };
const dates = { start: '20261214', end: '20270425' };
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'join-')); main = join(root, 'main'); ion = join(root, 'ion');
  put(main, {
    'routes.txt': 'route_id,route_short_name\n201,201\n', 'trips.txt': 'route_id,service_id,trip_id,shape_id,trip_headsign\n201,WK,900,s1,"Conestoga, via Fischer"',
    'stops.txt': 'stop_id,stop_name\n1,Main terminal\n', 'stop_times.txt': 'trip_id,stop_id,stop_sequence\n900,1,1\n', 'shapes.txt': 'shape_id,shape_pt_lat\ns1,43\n',
    'calendar.txt': 'service_id,monday,start_date,end_date\nWK,1,20261214,20270425\n', 'calendar_dates.txt': 'service_id,date,exception_type\nWK,20261225,2\n',
  });
  put(ion, {
    'routes.txt': 'route_id,route_short_name,route_long_name\n301,301,ION light rail\n', 'trips.txt': 'trip_id,route_id,service_id,shape_id\n263,301,WK,i1\n',
    'stops.txt': 'stop_id,stop_name\n1,Another name\n60,"Willis Way, ION"\n', 'stop_times.txt': 'trip_id,stop_sequence,stop_id\n263,1,60\n', 'shapes.txt': 'shape_id,shape_pt_lat\ni1,43.4\n',
    'calendar_dates.txt': 'service_id,date,exception_type\nWK,20261130,1\nWK,20261215,1\nWK,20270501,1\n',
  });
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('joinTimetable', () => {
  it("adds the second timetable's trips under their own ids, and leaves the main one's rows as they were", () => {
    const before = rows('trips.txt');
    joinTimetable(main, ion, 'second1:', dates);
    expect(rows('trips.txt')[0]).toEqual(before[0]);
    expect(rows('trips.txt')[1]).toMatchObject({ trip_id: '263', route_id: '301', shape_id: 'i1', service_id: 'second1:WK' });
    expect(rows('stop_times.txt').map(r => [r.trip_id, r.stop_id, r.stop_sequence])).toEqual([['900', '1', '1'], ['263', '60', '1']]);
    expect(rows('routes.txt')[1]).toEqual({ route_id: '301', route_short_name: '301', route_long_name: 'ION light rail' });
  });
  it("keeps the main file's line ends, whichever the second has (GRT's are Windows ones)", () => {
    const windows = (dir: string) => { for (const f of ['trips.txt', 'stop_times.txt', 'calendar_dates.txt']) writeFileSync(join(dir, f), readFileSync(join(dir, f), 'utf8').replace(/\r?\n/g, '\r\n')); };
    windows(main);
    joinTimetable(main, ion, 'second1:', dates);
    const text = readFileSync(join(main, 'trips.txt'), 'utf8');
    expect(text.match(/(?<!\r)\n/g)).toBeNull();
    // Every reader the analysis uses finds both timetables' trips.
    expect([...tripsTxtIds(text)]).toEqual(['900', '263']);
    expect(readCsvByLine(text).map(r => r.trip_id)).toEqual(['900', '263']);
    expect(readCsv(text).map(r => r.trip_id)).toEqual(['900', '263']);
    // Cut by route afterwards (CIV-6291), each timetable's route has its own stop times.
    expect(cutStopTimesByRoute(main)).toBe(2);
    for (const [route, trip] of [['201', '900'], ['301', '263']]) expect(readCsvByLine(readFileSync(stopTimesFileFor(main, route), 'utf8')).map(r => r.trip_id)).toEqual([trip]);
  });
  it('keeps the main row for a stop both list, and a name with a comma whole', () => {
    joinTimetable(main, ion, 'second1:', dates);
    expect(rows('stops.txt')).toEqual([{ stop_id: '1', stop_name: 'Main terminal' }, { stop_id: '60', stop_name: 'Willis Way, ION' }]);
  });
  it("never runs the second calendar onto the main one's, nor past its dates, so each day still picks the same timetable", () => {
    const before = coverage(main);
    joinTimetable(main, ion, 'second1:', dates);
    expect(coverage(main)).toEqual(before);
    expect(rows('calendar_dates.txt').map(r => `${r.service_id} ${r.date}`)).toEqual(['WK 20261225', 'second1:WK 20261215']);
  });
  it('cuts a second calendar that has weekly rows to the same dates', () => {
    put(ion, { 'calendar.txt': 'service_id,monday,start_date,end_date\nA,1,20261101,20271231\nB,1,20261101,20261201\n' });
    joinTimetable(main, ion, 'second1:', dates);
    expect(rows('calendar.txt').slice(1)).toEqual([{ service_id: 'second1:A', monday: '1', start_date: '20261214', end_date: '20270425' }]);
  });
  it('refuses two timetables that share a trip id: a live trip could then be either', () => {
    put(ion, { 'trips.txt': 'trip_id,route_id,service_id,shape_id\n900,301,WK,i1\n' });
    expect(() => joinTimetable(main, ion, 'second1:', dates)).toThrow(/share 1 trip_ids \(e\.g\. 900\)/);
  });
});

it('the second timetable covering the most of the days is the one joined', () => {
  const feed = (key: string, start: string, end: string) => ({ key, dir: key, version: null, start, end });
  const days = ['2026-12-15', '2026-12-16', '2026-12-17'];
  expect(mostDates([feed('old', '20261101', '20261215'), feed('new', '20261216', '20270425')], days)!.key).toBe('new');
  expect(mostDates([], days)).toBeNull();
});

describe('recordings from before a feed was fixed (liveRecordedFrom)', () => {
  it('GRT counts from the first day on its working feed, with ION as its second timetable', () => {
    expect(loadLiveAgencyConfig('grt')).toMatchObject({ recordedFrom: '2026-12-15', secondTimetables: 1 });
    expect(loadLiveAgencyConfig('hamilton')).toMatchObject({ recordedFrom: null });
  });
  it('drops snapshots before it, and takes nothing but a date', () => {
    const snap = { capturedAt: 100, vehicles: [{ id: 'a', r: '301', lat: 0, lon: 0 }] };
    expect(splitSnapshot(snap, () => true, null, [], 101).size).toBe(0);
    expect(splitSnapshot(snap, () => true, null, [], 100).size).toBe(1);
    expect(() => liveAgencyConfig('grt', 'America/Toronto', { liveRecordedFrom: 'December 15' })).toThrow(/must be a date/);
  });
});
