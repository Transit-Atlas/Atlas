import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { RECORDER_SILENT_SEC, inServiceGapSec, noServiceLine, silentFeeds, type RecorderFeedState } from '../ops/recorderSilent';
import { withTimetable } from '../ops/recorderSilentR2';
import type { TimetableArchive } from '../ops/recorderTimetable';

// CIV-7544: Kingston has no buses on December 25, and its recorder feed was reported as silent. Its calendar is calendar_dates.txt only.
const TZ = 'America/Toronto';
const at = (day: number, h: number, m = 0) => Date.UTC(2026, 11, day, h + 5, m) / 1000; // Toronto is 5 hours behind UTC in December
const service = Array.from({ length: 24 }, (_, h) => h >= 6 || h < 2);
const quiet = (newestSec: number | null, slug = 'kingston'): RecorderFeedState => ({ slug, newestSec, timeZone: TZ, serviceHours: service });

/** A timetable: each trip with its route, service, first and last time; each service's dates. */
async function zip(trips: [id: string, route: string, service: string, from: string, to: string][], dates: Record<string, string[]>, more: Record<string, string> = {}) {
  const z = new JSZip();
  z.file('trips.txt', ['route_id,service_id,trip_id', ...trips.map(t => `${t[1]},${t[2]},${t[0]}`)].join('\n'));
  z.file('calendar_dates.txt', ['service_id,date,exception_type', ...Object.entries(dates).flatMap(([s, ds]) => ds.map(d => `${s},202612${d},1`))].join('\n'));
  z.file('stop_times.txt', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...trips.flatMap(t => [`${t[0]},${t[3]},${t[3]},a,1`, `${t[0]},,,b,2`, `${t[0]},${t[4]},${t[4]},c,3`])].join('\n'));
  for (const [name, text] of Object.entries(more)) z.file(name, text);
  return z.generateAsync({ type: 'nodebuffer' });
}
const archive = (files: Record<string, Buffer>): TimetableArchive => ({
  list: async prefix => Object.keys(files).filter(k => k.startsWith(prefix)).map(key => ({ key, lastModified: new Date(0) })),
  get: async key => files[key] ?? null,
});
const only = async (buf: Promise<Buffer>, slug = 'kingston') => archive({ [`gtfs/archive/${slug}/20261201-a.zip`]: await buf });
const silent = async (state: RecorderFeedState, now: number, from: TimetableArchive) => silentFeeds([await withTimetable(state, now, from)], now);

const DAY: [string, string, string, string, string] = ['day', '1', 'wk', '06:00:00', '26:52:00'];
const HOLIDAY = { wk: ['22', '23', '24', '26', '28'] }; // none on the 25th

describe('a recorder feed that is quiet because no trips run', () => {
  it('is not reported on a day with no trips', async () => {
    const state = quiet(at(25, 2, 48)); // the last December 24 trip ends at 2:52 AM
    expect(silentFeeds([state], at(25, 12))).toEqual(['kingston']); // without the timetable: the false alarm
    expect(await silent(state, at(25, 12), await only(zip([DAY], HOLIDAY)))).toEqual([]);
  });
  it('is reported when it goes quiet on a day with trips', async () => {
    expect(await silent(quiet(at(24, 9)), at(24, 11, 30), await only(zip([DAY], HOLIDAY)))).toEqual(['kingston']);
  });
  it('is reported again once trips should be back', async () => {
    const from = await only(zip([DAY], HOLIDAY));
    expect(await silent(quiet(at(25, 2, 48)), at(26, 7, 30), from)).toEqual([]);
    expect(await silent(quiet(at(25, 2, 48)), at(26, 8, 5), from)).toEqual(['kingston']);
  });
  it('counts only the hours trips run when a holiday starts late', async () => {
    const late = await only(zip([DAY, ['late', '1', 'hol', '10:00:00', '18:00:00']], { ...HOLIDAY, hol: ['25'] }));
    expect(await silent(quiet(at(25, 2, 48)), at(25, 11, 30), late)).toEqual([]);
    expect(await silent(quiet(at(25, 2, 48)), at(25, 12, 30), late)).toEqual(['kingston']);
  });
});

describe('the alert stays when the timetable cannot settle it', () => {
  const state = quiet(at(25, 2, 48)), now = at(25, 12);
  it.each<[string, () => Promise<TimetableArchive> | TimetableArchive]>([
    ['the archive cannot be listed', () => ({ list: () => Promise.reject(new Error('no')), get: async () => null })],
    ['there is no archived timetable', () => archive({})],
    ['the file is gone', () => ({ list: async () => [{ key: 'gtfs/archive/kingston/a.zip', lastModified: null }], get: async () => null })],
    ['the file is not a timetable', () => archive({ 'gtfs/archive/kingston/a.zip': Buffer.from('x') })],
    ['the timetable ends before the day', () => only(zip([DAY], { wk: ['22', '23', '24'] }))],
    ['trips are given by frequency', () => only(zip([DAY], HOLIDAY, { 'frequencies.txt': 'trip_id,start_time,end_time,headway_secs\nday,06:00:00,20:00:00,600' }))],
    ['it had no trips when the feed last recorded a vehicle', () => only(zip([['day', '1', 'wk', '06:00:00', '20:00:00']], HOLIDAY))],
  ])('%s', async (_, from) => {
    expect(await silent(state, now, await from())).toEqual(['kingston']);
  });
  it('the feed has no vehicle in the days listed', async () => {
    expect(await silent(quiet(null), now, await only(zip([DAY], HOLIDAY)))).toEqual(['kingston']);
  });
  it('the timetable has none of the routes the recorder keeps', async () => {
    expect(await silent(quiet(at(25, 2, 48), 'edmonton'), now, await only(zip([DAY], HOLIDAY), 'edmonton'))).toEqual(['edmonton']);
  });
  it('a second timetable is missing (GRT, whose light rail has its own)', async () => {
    const grt = zip([['day', '201', 'wk', '06:00:00', '26:52:00']], HOLIDAY), rail = zip([['rail', '301', 'wk', '06:00:00', '26:00:00']], HOLIDAY);
    expect(await silent(quiet(at(25, 2, 48), 'grt'), now, await only(grt, 'grt'))).toEqual(['grt']);
    expect(await silent(quiet(at(25, 2, 48), 'grt'), now, archive({ 'gtfs/archive/grt/a.zip': await grt, 'gtfs/archive/grt--supplemental-1/b.zip': await rail }))).toEqual([]);
  });
});

it('measures only the minutes a trip runs', () => {
  expect(inServiceGapSec(at(24, 9), at(24, 13), TZ, service, sec => sec < at(24, 10))).toBe(3600);
  expect(inServiceGapSec(at(24, 9), at(24, 13), TZ, service)).toBeGreaterThan(RECORDER_SILENT_SEC);
});

it('the log line has a count and no agency', () => {
  expect(noServiceLine(1)).toBe('1 Live recorder feed is quiet with no service in the timetable, so not reported');
  expect(noServiceLine(2)).toContain('2 Live recorder feeds are');
});
