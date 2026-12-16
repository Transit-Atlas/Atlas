// CIV-6242: an ended file whose map is a holiday or break week is built once more with its usual week. Invented calendar, in the
// shape of the University of Michigan's: thin from December 19, the file's last day January 2.
import { describe, expect, it } from 'vitest';
import { evaluateAgency, type ArtifactSummary } from '../releaseDiff.js';
import { pickRiderWeek } from '../serviceDays.js';
import { keptOnUnusualWeek, restoresUsualWeek } from '../usualWeekAfterEnd.js';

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

it('the usual week is still found in a file that has ended', () => {
  const days = (on: boolean) => ({ monday: on ? '1' : '0', tuesday: on ? '1' : '0', wednesday: on ? '1' : '0', thursday: on ? '1' : '0', friday: on ? '1' : '0', saturday: '0', sunday: '0' });
  const feed = {
    calendar: [{ service_id: 'term', start_date: '20260901', end_date: '20261218', ...days(true) }, { service_id: 'break', start_date: '20261219', end_date: '20270102', ...days(true) }],
    calendarDates: [],
    trips: [...Array.from({ length: 40 }, () => ({ service_id: 'term', route_id: 'r' })), ...Array.from({ length: 5 }, () => ({ service_id: 'break', route_id: 'r' }))],
    routes: [{ route_id: 'r', route_short_name: 'R' }],
  } as never as Parameters<typeof pickRiderWeek>[0];
  const week = pickRiderWeek({ ...feed, anchor: '20270104', runningWeek: false }).week;
  expect(week.dates.Monday! < '20261219').toBe(true);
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
