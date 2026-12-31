import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Timetable } from '../../shared/timetable';
import { readBack, readLive, timetableKey, timetableProblems, timetableTimeProblems, type RouteFile } from './addTimetables';

// CIV-7521: a timetable goes up only beside the live route file it matches.
const row = (over: Record<string, unknown> = {}) => ({ properties: { routeId: '10', directionId: 0, day: 'Weekday', headsign: 'Mall', stopOrder: ['a', 'b'], departuresByHour: { 7: 1, 8: 2 }, ...over } });
const file = (...rows: Array<{ properties: Record<string, unknown> }>): RouteFile => ({ features: rows });
// Leaves b, the row's last stop, at 7:10, 8:10 and 8:40, or `late` minutes later.
const trip = (at: number, days: number): Timetable['trips'][number] => [0, 0, days, [0, at - 10, at - 10, 1, at, at]];
const timetable = (days = 1, late = 0): Timetable => ({ v: 1, referenceDate: '20261116', days: { Weekday: '20261116', Saturday: null, Sunday: null }, places: ['a', 'b'], routes: [['10', '10']], headsigns: ['Mall'], trips: [430, 490, 520].map(at => trip(at + late, days)) });

describe('add-timetables (CIV-7521)', () => {
  it('matches a build with the same destinations, stops and departures, whatever else the newer code added', () => {
    expect(timetableProblems(file(row()), file(row({ rowOwnArrivalsByPeriod: { amPeak: 3 } })), timetable())).toEqual([]);
  });
  it('refuses a different stop, hour, destination or day', () => {
    expect(timetableProblems(file(row()), file(row({ stopOrder: ['a', 'c'] })), timetable())).toHaveLength(1);
    expect(timetableProblems(file(row()), file(row({ departuresByHour: { 7: 1, 8: 1 } })), timetable()).filter(p => p.startsWith('stops or hourly'))).toHaveLength(1);
    expect(timetableProblems(file(row()), file(row({ headsign: 'Airport' })), timetable())).toHaveLength(2);
    expect(timetableProblems(file(row()), file(row(), row({ day: 'Saturday' })), timetable()).filter(p => p.startsWith('only in the rebuild'))).toHaveLength(1);
  });
  it('refuses a timetable with no trips on a day the live file shows', () => {
    expect(timetableProblems(file(row()), file(row()), timetable(2))).toContain('no trips in the timetable: 10 | Weekday');
  });
  it('refuses a timetable whose times are not the live rows\' (every bus 3 hours late, one trip a day, or trips with no stops)', () => {
    const one = { ...timetable(), trips: timetable().trips.slice(0, 1) };
    const bare = { ...timetable(), trips: timetable().trips.map(([route, sign, days]): Timetable['trips'][number] => [route, sign, days, []]) };
    for (const wrong of [timetable(1, 180), one, bare]) expect(timetableProblems(file(row()), file(row()), wrong)).toHaveLength(1);
  });
  it('compares a row that has no stop list, and counts a row with no hours', () => {
    const noStops = row({ stopOrder: undefined }), noHours = row({ departuresByHour: {} });
    expect(timetableProblems(file(noStops), file(noStops), timetable())).toEqual([]);
    expect(timetableProblems(file(noStops), file(noStops), timetable(1, 180))).toHaveLength(1);
    expect(timetableTimeProblems(file(row(), noStops, noHours), timetable())).toEqual({ problems: [], missed: [], read: 2, unread: 1 });
  });
  it('refuses when the build has no hours to compare', () => {
    const bare = file(row({ departuresByHour: undefined }));
    expect(timetableProblems(bare, bare, timetable())).toHaveLength(1);
  });
  it('holds the live file to the older code\'s rebuild, and the timetable to its own', () => {
    const live = file(row({ departuresByHour: { 7: 1, 8: 3 } }));
    expect(timetableProblems(live, file(row()), timetable())).toHaveLength(1);
    expect(timetableProblems(live, file(row()), timetable(), live)).toEqual([]);
    expect(timetableProblems(live, file(row()), timetable(1, 180), live)).toHaveLength(1);
  });
  it('lists a row that misses where another row of its route and day fits', () => {
    const { problems, missed } = timetableTimeProblems(file(row(), row({ headsign: 'Airport', departuresByHour: { 7: 1 } })), timetable());
    expect([problems, missed]).toEqual([[], ['10 | 0 | Weekday | Airport']]);
  });
  it('refuses one direction an hour late while the other fits (Mountain Metro)', () => {
    const both = file(row(), row({ directionId: 1, headsign: 'Airport' }));
    const day = (late: number) => ({ ...timetable(), headsigns: ['Mall', 'Airport'], tripDirections: [0, 0, 0, 1, 1, 1],
      trips: [...timetable().trips, ...timetable(1, late).trips.map(([route, , days, visits]): Timetable['trips'][number] => [route, 1, days, visits])] });
    expect(timetableProblems(both, both, day(0))).toEqual([]);
    expect(timetableProblems(both, both, day(60))).toEqual(["the timetable's times don't give its rows' departures by hour: 10 | 1 | Weekday"]);
  });
  it('a direction whose only row counts some of its buses fits while the timetable has them all', () => {
    const some = file(row({ departuresByHour: { 8: 2 } }));
    expect(timetableProblems(some, some, timetable())).toEqual([]);
    expect(timetableProblems(some, some, timetable(1, 60))).toHaveLength(1);
  });
  it('reads a row at a platform by its station', () => {
    const platform = row({ stopOrder: ['a', 'b1'] });
    expect(timetableTimeProblems(file(platform), { ...timetable(), childStops: { b1: [0, 1] } }).problems).toEqual([]);
  });
  it('refuses a live file with nothing to compare', () => {
    expect(timetableProblems(file(), file(row()), timetable())).toHaveLength(1);
  });
  it('writes only an agency timetable', () => {
    expect(timetableKey('high-valley')).toBe('atlas/high-valley-timetable.json');
    expect(() => timetableKey('../release')).toThrow();
  });
});

const storage = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@aws-sdk/client-s3', async original => ({ ...await original<object>(), S3Client: class { send = storage.send; } }));

describe('reading a live file (CIV-7521, CIV-7817)', () => {
  const saved = (text: string) => ({ Body: { transformToString: async () => text } });
  const fails = (name: string, status?: number) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
  const web = vi.fn();

  beforeEach(() => {
    for (const key of ['R2_ACCOUNT_ID', 'R2_BUCKET_NAME', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']) vi.stubEnv(key, 'made-up');
    vi.stubEnv('ATLAS_KEPT_RELEASE', '');
    vi.stubGlobal('fetch', web);
    storage.send.mockReset();
    web.mockReset();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('reads storage, not the public address, where the keys are set', async () => {
    storage.send.mockResolvedValue(saved('{"a":1}'));
    expect(await readLive('atlas/x.json')).toBe('{"a":1}');
    expect(web).not.toHaveBeenCalled();
  });

  it('gives null only for a missing file', async () => {
    storage.send.mockRejectedValue(fails('NoSuchKey', 404));
    expect(await readLive('atlas/x.json')).toBeNull();
  });

  it.each([['AccessDenied', 403], ['InvalidAccessKeyId', 403], ['SignatureDoesNotMatch', 403], ['NoSuchBucket', 404], ['Error', undefined]])('throws on %s, never reads it as missing', async (name, status) => {
    storage.send.mockRejectedValue(fails(name, status));
    await expect(readLive('atlas/x.json')).rejects.toThrow(name);
    expect(web).not.toHaveBeenCalled();
  });

  it('uses the public address without keys: null for a 404 only', async () => {
    vi.stubEnv('R2_ACCESS_KEY_ID', '');
    web.mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(new Response('', { status: 403 }));
    expect(await readLive('atlas/x.json')).toBeNull();
    await expect(readLive('atlas/x.json')).rejects.toThrow('403');
    expect(storage.send).not.toHaveBeenCalled();
  });

  it('reads a written file back: the same, different, or not there', async () => {
    storage.send.mockResolvedValueOnce(saved('{"a":1}')).mockResolvedValueOnce(saved('{"a":2}')).mockRejectedValueOnce(fails('NoSuchKey', 404));
    const source = Buffer.from('{"a":1}');
    expect((await readBack('x', source)).ok).toBe(true);
    expect((await readBack('x', source)).line).toContain('not the source file (got ');
    expect((await readBack('x', source)).line).toContain('there is none');
  });
});
