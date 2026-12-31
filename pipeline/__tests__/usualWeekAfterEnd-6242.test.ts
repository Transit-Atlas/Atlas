// CIV-6242: an ended file whose map is a holiday or break week is built once more with its usual week. Invented calendar, in the
// shape of the University of Michigan's: thin from December 19, the file's last day January 2.
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateAgency, type ArtifactSummary } from '../releaseDiff.js';
import { markFeedStale, stampFeedRead } from '../refreshMeta.js';
import { lastOrdinaryWeek } from '../serviceWeekKey.js';
import { keepAddedDate, keptOnUnusualWeek, mapBuiltAt, rehearsesFailedDownload, restoresUsualWeek, savedCopyDate, savedCopyLine, savedLiveCopy } from '../usualWeekAfterEnd.js';

const um = { liveUnusual: 'break' as const, ends: ['20270102'], todayYmd: '20270104', sameFile: true };

describe('which agencies get their usual week back', () => {
  it('one on a break week, its file ended, with no newer file', () => {
    expect(restoresUsualWeek(um)).toBe(true);
    expect(restoresUsualWeek({ ...um, liveUnusual: 'holiday' })).toBe(true);
  });
  it('once: the rebuilt map carries no mark', () => {
    expect(restoresUsualWeek({ ...um, liveUnusual: null })).toBe(false);
    expect(restoresUsualWeek({ ...um, liveUnusual: undefined })).toBe(false);
  });
  it('not before the week it ended in is over, by the last of its files', () => {
    expect(restoresUsualWeek({ ...um, todayYmd: '20270103' })).toBe(false);
    expect(restoresUsualWeek({ ...um, ends: ['20261220', '20270105'], todayYmd: '20270106' })).toBe(false);
  });
  it('not from another file, or one with no end date', () => {
    expect(restoresUsualWeek({ ...um, sameFile: false })).toBe(false);
    expect(restoresUsualWeek({ ...um, ends: [null] })).toBe(false);
  });
});

describe('the last ordinary week of an ended file', () => {
  const zipped = (calendar: string[]) => {
    const zip = new JSZip();
    zip.file('calendar.txt', ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', ...calendar].join('\n'));
    zip.file('routes.txt', 'route_id,route_short_name\nr,R');
    zip.file('trips.txt', ['route_id,service_id,trip_id', ...Array.from({ length: 45 }, (_, i) => `r,${i < 40 ? 'term' : 'break'},t${i}`)].join('\n'));
    return zip.generateAsync({ type: 'nodebuffer' });
  };
  it('is the week before a break that fills its last two weeks on the same routes', async () => {
    expect(await lastOrdinaryWeek(await zipped(['term,1,1,1,1,1,1,1,20260901,20261220', 'break,1,1,1,1,1,1,1,20261221,20270102']), '20270102', { region: 'Michigan' })).toBe('20261214');
  });
  it('is none where the file holds only holiday weeks', async () => {
    expect(await lastOrdinaryWeek(await zipped(['break,1,1,1,1,1,1,1,20261221,20270102']), '20270102', { region: 'Michigan' })).toBeNull();
  });
});

it('the release check passes that one ended output, in yellow, and no other', () => {
  const output = (hash: string, trips: number) => ({
    counts: { stops: 100, stopPoints: 100, routes: 1, lines: 1, departures: { Weekday: trips } }, modes: ['Bus'], contentHash: hash, routeSignatures: ['R|0,0|1,1'],
    lineRouteIds: { R: ['r'] }, lineTrips: { R: [trips, 0, 0] }, weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null, filterHeadways: {}, dayFeatures: { Weekday: 1 },
  }) as never as ArtifactSummary;
  const live = { ...output('break', 204), unusualWeek: 'break' as const };
  const level = (usualAfterEnd?: string) => evaluateAgency({ slug: 'um', live, next: output('usual', 1676), service: { end: '20270102', usualAfterEnd }, allowMissingLive: false }, [], '20270104').filter(f => f.flag === 'expired').map(f => f.level);
  expect(level('20270102')).toEqual(['yellow']);
  expect(level()).toEqual(['red']);
  expect(level('20261220')).toEqual(['red']);
});

it('the run names each agency still on a holiday or break week, and why', async () => {
  const live: Record<string, { unusualWeek?: 'holiday' | 'break' }> = { b: { unusualWeek: 'break' }, a: { unusualWeek: 'holiday' }, c: {} };
  const kept = [{ slug: 'b', why: 'stale (feed unavailable: 503)' }, { slug: 'a', why: 'refused (line-lost)' }, { slug: 'c', why: 'stale' }, { slug: 'd', why: 'stale' }];
  expect(await keptOnUnusualWeek(kept, async slug => { if (slug === 'd') throw new Error('no read'); return live[slug]; })).toEqual([
    'a (holiday week): refused (line-lost)', 'b (break week): stale (feed unavailable: 503)', "d (its live map couldn't be read): stale",
  ]);
});

describe('a rehearsed failed download', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('is for the named agencies in a no-write run, never in a write run', () => {
    vi.stubEnv('ATLAS_REHEARSE_FAILED_DOWNLOADS', 'guelph um-transit');
    vi.stubEnv('ATLAS_NO_WRITE', '1');
    expect([rehearsesFailedDownload('guelph'), rehearsesFailedDownload('um-transit'), rehearsesFailedDownload('stm')]).toEqual([true, true, false]);
    vi.stubEnv('ATLAS_NO_WRITE', '');
    expect(rehearsesFailedDownload('guelph')).toBe(false);
  });
});

it('a build from the saved copy keeps the date the schedule was added, and the release still takes what the refresh let through', () => {
  const agency = { slug: 'x', lastRefreshedAt: '2027-01-04', calendarSwitchMatch: { live: 'a', next: 'b', refreshedAt: '2027-01-04' } };
  keepAddedDate(agency, '2026-12-28');
  expect(agency).toEqual({ slug: 'x', lastRefreshedAt: '2026-12-28', copyBuiltAt: '2027-01-04', calendarSwitchMatch: { live: 'a', next: 'b', refreshedAt: '2026-12-28' } });
  // The next file is compared with the weeks this build shows (newPeriodCheck), not with the day the schedule was added.
  expect(mapBuiltAt(agency)).toBe('2027-01-04');
  expect(mapBuiltAt({ lastRefreshedAt: '2027-01-11', copyBuiltAt: '2027-01-04' })).toBe('2027-01-11');
  expect(mapBuiltAt({ lastRefreshedAt: '2026-12-28' })).toBe('2026-12-28');
  keepAddedDate(agency, null);
  expect(agency.lastRefreshedAt).toBe('2026-12-28');
});

it('a map built once more after the saved copy keeps that date too, and one built from a downloaded file moves it', () => {
  const again = (agency: Parameters<typeof savedCopyDate>[0]) => { const keep = savedCopyDate(agency); agency.lastRefreshedAt = '2027-01-04'; delete agency.copyBuiltAt; keep(); return agency; };
  expect(again({ lastRefreshedAt: '2026-12-28', copyBuiltAt: '2027-01-04' })).toEqual({ lastRefreshedAt: '2026-12-28', copyBuiltAt: '2027-01-04' });
  expect(again({ lastRefreshedAt: '2026-12-28' })).toEqual({ lastRefreshedAt: '2027-01-04' });
});

it('the run report lists a saved copy that was built, never one the release check refused', () => {
  const savedCopy = { reason: 'HTTP 503', ended: false, expiry: '20270404' };
  expect(savedCopyLine('x', { savedCopy, processed: true, summary: 'refreshed' }, '20261228')).toBe('x: HTTP 503; the saved file runs to 20270404, last checked 20261228 (refreshed)');
  expect(savedCopyLine('x', { savedCopy, summary: 'refused (line-lost)' }, '20261228')).toBeNull();
  expect(savedCopyLine('x', { processed: true, summary: 'refreshed' }, '20261228')).toBeNull();
});

// CIV-6242, CIV-8073: a download that fails on January 4 must not leave a holiday map up. The file it was built from stands in,
// ended (the University of Michigan at 204 weekday trips instead of its usual 1,676) or still running (Savannah).
describe('a failed download on a holiday map', () => {
  const buf = Buffer.from('zip'), key = '20270404-abc';
  const agency = { lastRawArchiveKey: key, lastRefreshedAt: '2026-12-31', lastServiceWeek: 'holiday+w1' };
  const base = {
    live: { unusualWeek: 'holiday' as const, builtFeed: 'contents' }, agency, todayYmd: '20270104',
    getArchive: async () => buf as Buffer | null, infoOf: async () => ({ feedExpiry: '20270404' as string | null, feedVersion: 'v7' }), contentKeyOf: () => 'contents', weekKeyOf: async () => 'ordinary' as string | null,
  };
  const ended = async () => ({ feedExpiry: '20270102', feedVersion: null });
  const read = (change: Partial<Parameters<typeof savedLiveCopy>[0]>) => savedLiveCopy({ ...base, ...change });

  it('reads the live map\'s own file, ended or still running', async () => {
    expect(await read({ infoOf: ended })).toEqual({ buf, expiry: '20270102', version: null, key, ended: true });
    expect(await read({})).toEqual({ buf, expiry: '20270404', version: 'v7', key, ended: false });
    expect(await read({ live: { ...base.live, unusualWeek: 'break' } })).toMatchObject({ ended: false });
  });
  it('not where the map is an ordinary week, or the copy is missing or unreadable, ended or not', async () => {
    for (const infoOf of [ended, base.infoOf]) {
      expect(await read({ infoOf, live: { builtFeed: 'contents' } })).toBeNull();
      expect(await read({ infoOf, live: null })).toBeNull();
      expect(await read({ infoOf, getArchive: async () => null })).toBeNull();
      expect(await read({ infoOf, getArchive: async () => { throw new Error('no read'); } })).toBeNull();
      expect(await read({ infoOf, agency: { ...agency, lastRawArchiveKey: null } })).toBeNull();
    }
    expect(await read({ infoOf: async () => { throw new Error('not a zip'); } })).toBeNull();
  });
  it('a running file only where it is the one the map names', async () => {
    expect(await read({ contentKeyOf: () => 'other' })).toBeNull();
    expect(await read({ live: { unusualWeek: 'holiday' } })).toBeNull();
  });
  it('a running file only once the week the map shows is over', async () => {
    expect(await read({ todayYmd: '20270103' })).toBeNull();
    expect(await read({ agency: { ...agency, lastRefreshedAt: '2027-01-04' } })).toBeNull();
    expect(await read({ agency: { ...agency, lastRefreshedAt: null } })).toBeNull();
  });
  it('a running file only where it runs other service now: a break that goes on keeps its map', async () => {
    expect(await read({ weekKeyOf: async () => 'holiday' })).toBeNull();
    expect(await read({ weekKeyOf: async () => null })).toBeNull();
  });
  it.each([{ refusedFeedSha256: 'x' }, { refusedSince: '20261228' }, { heldFeedStart: '20270110' }, { endedFileSeen: '20261220' }, { replacedTimetableEnd: '20261220' }])('a running file never where Atlas has seen a newer one: %o', async seen => {
    expect(await read({ agency: { ...agency, ...seen } })).toBeNull();
  });
  it('an earlier failed download is no sign of a newer file; a file read and not usable is, until the file is read again', async () => {
    expect(await read({ agency: { ...agency, feedCheckProblem: 'download' } })).toMatchObject({ ended: false });
    for (const problem of ['invalid', 'no-routes'] as const) {
      const seen: typeof agency & { feedCheckProblem?: 'invalid' | 'no-routes' | 'download' } = { ...agency, feedCheckProblem: problem };
      stampFeedRead(seen, { ownFileRead: false });
      markFeedStale(seen, { reason: 'HTTP 503', todayYmd: '20270104', problem: 'download' });
      expect(await read({ agency: seen })).toBeNull();
      stampFeedRead(seen, { ownFileRead: true });
      stampFeedRead(seen, { ownFileRead: false });
      expect(await read({ agency: seen })).toMatchObject({ ended: false });
    }
  });
});
