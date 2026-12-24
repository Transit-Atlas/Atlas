import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  earliestFileDate, normalizeRunDate, renderReport, scanAgency, scanFeeds, type FeedRows, type RiderWeekSide,
} from './compare-rider-weeks';
import type { DayName } from '../../shared/rules/days.js';

// Fixes list item 8 (CIV-6050): the scan that replaces the per-chat rewrites. Two tiny made-up
// feeds, each version read by a stand-in picker: the base reads the week of Mon 2027-01-04, the
// change reads the week a week later, with Friday empty and a second Saturday trip on route 1.
// The assertions pin the CIV-6050 mistakes: all seven days listed (Saturday included), and trips
// counted (not routes) per route and day.

const DAYS: DayName[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const ymd = (monday: string, offset: number): string => {
  const d = new Date(Date.UTC(Number(monday.slice(0, 4)), Number(monday.slice(4, 6)) - 1, Number(monday.slice(6, 8)) + offset));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
};

const weekOf = (monday: string, services: Partial<Record<DayName, string[]>>) => ({
  week: {
    dates: Object.fromEntries(DAYS.map((day, i) => [day, ymd(monday, i)])),
    services: Object.fromEntries(DAYS.map(day => [day, services[day] ?? []])),
  },
});

const sideOf = (week: ReturnType<typeof weekOf>): RiderWeekSide => ({
  pickRiderWeek: (() => week) as unknown as RiderWeekSide['pickRiderWeek'],
  serviceAnchor: () => '20270106',
  feedVersionDate: () => null,
});

/** A stand-in side that records the file date it was picked with, and reads its feed version as given. */
const capturingSide = (versionDate: string | null, seen: Array<string | null | undefined>): RiderWeekSide => ({
  pickRiderWeek: ((input: { fileDate?: string | null }) => {
    seen.push(input.fileDate);
    return weekOf('20270104', {});
  }) as unknown as RiderWeekSide['pickRiderWeek'],
  serviceAnchor: () => '20270106',
  feedVersionDate: () => versionDate,
});

const baseSide = sideOf(weekOf('20270104', {
  Monday: ['WD'], Tuesday: ['WD'], Wednesday: ['WD'], Thursday: ['WD'], Friday: ['WD'], Saturday: ['SAT-A'], Sunday: ['SUN'],
}));
const changeSide = sideOf(weekOf('20270111', {
  Monday: ['WD'], Tuesday: ['WD'], Wednesday: ['WD'], Thursday: ['WD'], Saturday: ['SAT-B'], Sunday: ['SUN'],
}));

const zipOf = async (files: Record<string, string>): Promise<Buffer> => {
  const zip = new JSZip();
  for (const [name, text] of Object.entries(files)) zip.file(name, text);
  return zip.generateAsync({ type: 'nodebuffer' });
};

const calendarTxt = [
  'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
  'WD,1,1,1,1,1,0,0,20270101,20271231',
  'SAT-A,0,0,0,0,0,1,0,20270101,20271231',
  'SAT-B,0,0,0,0,0,1,0,20270101,20271231',
  'SUN,0,0,0,0,0,0,1,20270101,20271231',
].join('\n') + '\n';

const routesTxt = 'route_id,route_short_name,route_long_name\nR1,1,One\nR2,2,Two\n';

// Route 1: two weekday trips, one trip on SAT-A, two on SAT-B, one Sunday trip. Route 2: one each.
const tripsTxt = [
  'route_id,service_id,trip_id',
  'R1,WD,t1', 'R1,WD,t2', 'R1,SAT-A,t3', 'R1,SAT-B,t4', 'R1,SAT-B,t7', 'R1,SUN,t5',
  'R2,WD,t6', 'R2,SAT-A,t8', 'R2,SAT-B,t9', 'R2,SUN,t10',
].join('\n') + '\n';

describe('rider week scan (fixes item 8)', () => {
  it('reads the run date in either spelling and refuses impossible dates', () => {
    expect(normalizeRunDate('2027-01-05')).toBe('20270105');
    expect(normalizeRunDate('20270105')).toBe('20270105');
    expect(() => normalizeRunDate('2027-02-30')).toThrow('Not a date');
    expect(() => normalizeRunDate('next tuesday')).toThrow('Not a date');
  });

  it('reads the file date as the earliest valid date of the run date and the feed version date', () => {
    expect(earliestFileDate('20270105', null)).toBe('20270105');
    expect(earliestFileDate('20270105', '20261220')).toBe('20261220');
    expect(earliestFileDate('20270105', '20270201')).toBe('20270105');
    expect(earliestFileDate('20270105', 'not-a-date')).toBe('20270105');
    expect(earliestFileDate('not-a-date', null)).toBeNull();
  });

  // The CIV-6050 shape: a feed with no date-like feed_version. Real runs pass the run date as
  // the file date (process-gtfs.ts, combined in readWeek.ts), so the listing-end safeguard can
  // trip; passing the feed version alone gave null here and the safeguard never tripped.
  it('passes each side that earliest file date, the run date when its feed version gives none', () => {
    const rows: FeedRows = { calendar: [], calendarDates: [], trips: [], routes: [], feedVersion: null };
    const cases: Array<[string | null, string]> = [
      [null, '20270105'],
      ['20261220', '20261220'],
      ['20270201', '20270105'],
    ];
    for (const [versionDate, expected] of cases) {
      const seen: Array<string | null | undefined> = [];
      const side = capturingSide(versionDate, seen);
      scanAgency('alpha', rows, { side }, { side }, '20270105');
      expect(seen).toEqual([expected, expected]);
    }
  });

  it('lists all seven days per agency and the trips per route that differ, and lists feeds it cannot read', async () => {
    const alpha = await zipOf({ 'calendar.txt': calendarTxt, 'routes.txt': routesTxt, 'trips.txt': tripsTxt });
    const beta = await zipOf({ 'trips.txt': 'route_id,service_id,trip_id\nR2,SUN,only\n' });
    const scan = await scanFeeds([
      { slug: 'beta', buf: beta },
      { slug: 'broken', buf: Buffer.from('not a zip') },
      { slug: 'alpha', buf: alpha },
    ], baseSide, changeSide, '20270105');

    expect(scan.agencies.map(a => a.slug)).toEqual(['alpha', 'beta']);
    expect(scan.unreadable).toHaveLength(1);
    expect(scan.unreadable[0].slug).toBe('broken');
    expect(scan.unreadable[0].reason).toContain('could not read the feed zip');

    const [alphaWeek] = scan.agencies;
    expect(alphaWeek.dates).toHaveLength(7);
    expect(alphaWeek.dates.find(d => d.day === 'Saturday')).toEqual({ day: 'Saturday', base: '20270109', change: '20270116' });
    expect(alphaWeek.dates.find(d => d.day === 'Sunday')).toEqual({ day: 'Sunday', base: '20270110', change: '20270117' });
    expect(alphaWeek.changed).toBe(true);
    expect(alphaWeek.tripDiffs).toEqual([
      { routeId: 'R1', label: '1', day: 'Friday', base: 2, change: 0 },
      { routeId: 'R1', label: '1', day: 'Saturday', base: 1, change: 2 },
      { routeId: 'R2', label: '2', day: 'Friday', base: 1, change: 0 },
    ]);

    const report = renderReport(scan, {
      baseDir: '/base', changeDir: '/change', runDateYmd: '20270105', baseAnchor: '20270106', changeAnchor: '20270106',
    });
    expect(report).toMatch(/Saturday\s+2027-01-09 -> 2027-01-16/);
    expect(report).toContain('1 (R1) Saturday: 1 -> 2');
    expect(report).toContain('broken: could not read the feed zip');
  });

  it('says a feed reads the same on both sides when nothing differs', async () => {
    const alpha = await zipOf({ 'calendar.txt': calendarTxt, 'routes.txt': routesTxt, 'trips.txt': tripsTxt });
    const scan = await scanFeeds([{ slug: 'alpha', buf: alpha }], baseSide, baseSide, '20270105');
    expect(scan.agencies[0].changed).toBe(false);
    expect(scan.agencies[0].tripDiffs).toEqual([]);
    const report = renderReport(scan, {
      baseDir: '/base', changeDir: '/base', runDateYmd: '20270105', baseAnchor: '20270106', changeAnchor: '20270106',
    });
    expect(report).toContain('No trip differences.');
    expect(report).toContain('reading differs in 0');
  });
});
