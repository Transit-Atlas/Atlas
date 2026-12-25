// CIV-6242: an ended file whose map is a holiday or break week is built once more with its usual week. Invented calendar, in the
// shape of the University of Michigan's: thin from December 19, the file's last day January 2.
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateAgency, type ArtifactSummary } from '../releaseDiff.js';
import { lastOrdinaryWeek } from '../serviceWeekKey.js';
import { endedLiveCopy, keptOnUnusualWeek, rehearsesFailedDownload, restoresUsualWeek } from '../usualWeekAfterEnd.js';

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

// CIV-6242: a download that fails on January 4 must not leave a holiday map up when its own file has ended (the
// University of Michigan at 204 weekday trips instead of its usual 1,676): the archived file it was built from stands in.
describe('a failed download on a holiday map', () => {
  const copy = Buffer.from('zip');
  const base = { lastRawArchiveKey: 'gtfs/archive/umich/raw-abc.zip', todayYmd: '20270104', getArchive: async () => copy };
  it('reads the live map\'s own file where it has ended', async () => {
    expect(await endedLiveCopy({ ...base, liveUnusual: 'holiday', expiryOf: async () => '20270102' })).toEqual({ buf: copy, expiry: '20270102', key: base.lastRawArchiveKey });
  });
  it('not where the map is an ordinary week, the file runs on, or the copy is missing', async () => {
    expect(await endedLiveCopy({ ...base, liveUnusual: null, expiryOf: async () => '20270102' })).toBeNull();
    expect(await endedLiveCopy({ ...base, liveUnusual: 'break', expiryOf: async () => '20270301' })).toBeNull();
    expect(await endedLiveCopy({ ...base, liveUnusual: 'holiday', getArchive: async () => null, expiryOf: async () => '20270102' })).toBeNull();
    expect(await endedLiveCopy({ ...base, liveUnusual: 'holiday', lastRawArchiveKey: null, expiryOf: async () => '20270102' })).toBeNull();
  });
});
