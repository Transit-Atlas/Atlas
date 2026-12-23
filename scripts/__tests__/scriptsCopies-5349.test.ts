import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { distance } from '../research/coverage-grid/src/coverage.mjs';
// @ts-expect-error plain .mjs script, no types
import { pointGrid } from '../research/coverage-grid/src/grid.mjs';
import { LINEAR_PROJECT, LINEAR_TEAM } from '../../shared/linearClient';
import { parseGtfsCsv, serviceWindow, windowedDepartureTimes } from '../audit/auditFeeds';
import { increment, tierRank } from '../audit/auditShared';
import { serviceWindowFolders } from '../live/live-fetch-archive';
import { readCsv } from '../live/live-agency-summary';
import { windowServiceDates } from '../live/live-gtfs-for-window';
import { arg } from '../lib/cliArg';
import { lastServiceDay, watchFolders } from '../studioLiveWatch';
import { localDate, localHour } from '../../shared/liveAgencyConfig';
import { daysAfter } from '../../shared/routeMetrics';

// CIV-5349: each copy folded into one helper. Every expected value below was computed from the OLD code, before the
// fold, so a helper that reads a case differently from the copy it replaced fails here.

const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('CIV-5349: the ISO-date addDays copies are one daysAfter', () => {
  it('moves a date by whole days across month, year, leap-day and daylight-saving edges', () => {
    expect(daysAfter('2026-03-08', 1)).toBe('2026-03-09');
    expect(daysAfter('2026-03-08', -1)).toBe('2026-03-07');
    expect(daysAfter('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysAfter('2024-02-28', 1)).toBe('2024-02-29');
    expect(daysAfter('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysAfter('2026-01-01', -1)).toBe('2025-12-31');
    expect(daysAfter('2026-11-01', -1)).toBe('2026-10-31');
    expect(daysAfter('2026-11-01', 1)).toBe('2026-11-02');
  });
  it('windowServiceDates and serviceWindowFolders list the same days as before', () => {
    const now = Date.parse('2026-03-09T15:00:00Z');
    expect(windowServiceDates(3, now)).toEqual(['2026-03-06', '2026-03-07', '2026-03-08']);
    expect(serviceWindowFolders(2, now).map(f => f.day)).toEqual(['2026-03-07', '2026-03-08', '2026-03-09']);
  });
  it('the Studio Live watch reads its service days as before', () => {
    expect(lastServiceDay(new Date('2026-12-12T03:00:00Z'), 'America/Toronto', 4)).toBe('2026-12-10');
    expect(lastServiceDay(new Date('2026-12-12T15:00:00Z'), 'America/Toronto', 4)).toBe('2026-12-11');
    expect(watchFolders('2026-12-10')).toEqual([
      '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02',
      '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11',
    ]);
  });
  it('keeps no private copy in the scripts that had one', () => {
    for (const path of ['scripts/studioLiveWatch.ts', 'scripts/live/live-gtfs-for-window.ts', 'scripts/live/live-fetch-archive.ts', 'scripts/live/live-gtfs-for-date.ts', 'scripts/live/segment-delay/setup.ts']) {
      expect(source(path), path).not.toMatch(/T12:00:00Z`\) [+-] (?:n \* )?(?:DAY_MS|86400_000)\)\.toISOString/);
    }
  });
});

describe('CIV-5349: audit-route-labels reads CSV with the Live scripts\' readCsv', () => {
  const text = '\ufeffroute_id , route_short_name,route_long_name\r\n 1 ,"501","Queen, ""King"" car"\r\n\r\n2,,"Line\n2"\n3,only\n,,\n';
  it('strips the BOM, trims, keeps quoted commas and quotes, skips blank rows', () => {
    expect(readCsv(text)).toEqual([
      { route_id: '1', route_short_name: '501', route_long_name: 'Queen, "King" car' },
      { route_id: '2', route_short_name: '', route_long_name: 'Line\n2' },
      { route_id: '3', route_short_name: 'only', route_long_name: '' },
    ]);
  });
  it('gives no rows for an empty text, a header only, and an unterminated quote keeps its text', () => {
    expect(readCsv('')).toEqual([]);
    expect(readCsv('a,b\n')).toEqual([]);
    expect(readCsv('a,b\n1,"x')).toEqual([{ a: '1', b: 'x' }]);
  });
  it('has no private parseCsv left', () => {
    expect(source('scripts/audit/audit-route-labels.ts')).not.toMatch(/function parseCsv/);
  });
});

describe('CIV-5349: the audits read the day-type window and tiers through one helper', () => {
  it('windowedDepartureTimes keeps the departures inside the window, else all of them sorted', () => {
    const raw = (day: string, departureTimes: number[]) => ({ day, departureTimes }) as never;
    expect(windowedDepartureTimes(raw('Monday', [360, 420, 480, 600, 1300, 1320, 1330]))).toEqual([420, 480, 600, 1300, 1320]);
    expect(windowedDepartureTimes(raw('Tuesday', [1400, 400]))).toEqual([400, 1400]);
    expect(windowedDepartureTimes(raw('Monday', [500]))).toEqual([500]);
    expect(windowedDepartureTimes(raw('Monday', []))).toEqual([]);
    expect(windowedDepartureTimes(raw('Sunday', [500, 520, 540, 1300]))).toEqual([500, 520, 540, 1300]);
    expect(windowedDepartureTimes(raw('Saturday', [480, 500, 1400, 300]))).toEqual([480, 500]);
    expect(windowedDepartureTimes(raw('Sunday', [600, 550]))).toEqual([600, 550]);
    expect(windowedDepartureTimes(raw('Nope', [1, 2, 3]))).toEqual([]);
  });
  it('serviceWindow still answers null under two departures and flags a real opening and closing', () => {
    const raw = (day: string, departureTimes: number[]) => ({ day, departureTimes }) as never;
    expect(serviceWindow(raw('Monday', [360, 420, 480, 600, 1300, 1320, 1330]))).toEqual({ times: [420, 480, 600, 1300, 1320], actualOpening: false, actualClosing: false });
    expect(serviceWindow(raw('Tuesday', [1400, 400]))).toEqual({ times: [400, 1400], actualOpening: true, actualClosing: true });
    expect(serviceWindow(raw('Monday', [500]))).toBeNull();
    expect(serviceWindow(raw('Nope', [1, 2, 3]))).toBeNull();
  });
  it('increment counts from zero and tierRank puts span last', () => {
    const record: Record<string, number> = {};
    increment(record, 'a'); increment(record, 'a'); increment(record, 'b');
    expect(record).toEqual({ a: 2, b: 1 });
    expect(tierRank('10')).toBe(10);
    expect(tierRank('span')).toBe(Number.POSITIVE_INFINITY);
  });
  it('keeps no private copy in the audit scripts', () => {
    for (const path of ['audit-edge-gap-impact', 'audit-edge-gap-amounts', 'audit-frequency-candidates', 'audit-frequency-bias']) {
      expect(source(`scripts/audit/${path}.ts`), path).not.toMatch(/const increment =|productionWindow|productionTimes/);
    }
  });
});

describe('CIV-5349: one Linear team and project, one flag reader', () => {
  it('holds the pair in shared/linearClient.ts', () => {
    expect(LINEAR_TEAM).toBe('CIV');
    expect(LINEAR_PROJECT).toBe('Atlas');
    for (const path of ['scripts/agents/data-watch/run.ts', 'scripts/agents/bug-triage.ts', 'scripts/agents/feed-watch/feed-watch.ts']) {
      expect(source(path), path).not.toMatch(/'CIV'|'Atlas'/);
    }
  });
  it('arg reads the value after a flag, as the four copies did', () => {
    const saved = process.argv;
    try {
      process.argv = ['node', 'script', '--out', 'file.json', '--flag', '--last'];
      expect(arg('--out')).toBe('file.json');
      expect(arg('--flag')).toBe('--last');
      expect(arg('--last')).toBeUndefined();
      expect(arg('--missing')).toBeUndefined();
    } finally {
      process.argv = saved;
    }
    for (const path of ['scripts/agents/data-watch/run.ts', 'scripts/agents/bug-triage.ts', 'scripts/history/history-v2-pilot-shapes.ts', 'scripts/build/build-bustang-connections.ts']) {
      expect(source(path), path).not.toMatch(/process\.argv\.indexOf\(name\)/);
    }
  });
});

describe('CIV-5349: the Toronto hour and date read through the shared localHour and localDate', () => {
  it('reads the hour on a 24-hour clock, midnight as 0, and the date in Toronto', () => {
    const at = (iso: string) => Date.parse(iso);
    expect(localHour(at('2026-12-12T05:00:00Z'), 'America/Toronto')).toBe(0);
    expect(localHour(at('2026-12-12T04:59:00Z'), 'America/Toronto')).toBe(23);
    expect(localHour(at('2026-07-01T04:00:00Z'), 'America/Toronto')).toBe(0);
    expect(localHour(at('2026-12-12T23:30:00Z'), 'America/Toronto')).toBe(18);
    expect(localDate(at('2026-12-12T04:59:00Z'), 'America/Toronto')).toBe('2026-12-11');
    expect(localDate(at('2026-07-01T03:59:59Z'), 'America/Toronto')).toBe('2026-06-30');
    expect(localDate(at('2026-12-12T05:00:00Z'), 'America/Toronto')).toBe('2026-12-12');
  });
  it('the streetcar scripts keep no private hour or date formatter', () => {
    for (const path of ['scripts/research/streetcar-speeds.ts', 'scripts/research/streetcar-headways.ts']) {
      expect(source(path), path).not.toMatch(/function torontoHour|new Intl\.DateTimeFormat/);
    }
  });
});

describe('CIV-5349: coverage-grid keeps one haversine and no dead exports', () => {
  it('distance gives the metres the grid\'s own copy gave', () => {
    expect(distance([-79.4, 43.7], [-79.3, 43.8])).toBe(13717.187209731559);
    expect(distance([-79.38, 43.65], [-79.381, 43.651])).toBe(137.2500608654037);
    expect(distance([0, 0], [0, 0])).toBe(0);
    expect(distance([-122.4, 37.8], [-73.9, 40.7])).toBe(4135564.7405409846);
  });
  it('pointGrid finds the points within a straight-line distance', () => {
    const grid = pointGrid([[-79.38, 43.65], [-79.381, 43.651], [-79.3, 43.8]]);
    expect(grid.near([-79.38, 43.65], 200).sort()).toEqual([0, 1]);
    expect(grid.near([-79.38, 43.65], 100)).toEqual([0]);
  });
  it('bundles.mjs exports only US_STATE_FIPS, and the removed exports stay removed', () => {
    expect([...source('scripts/research/coverage-grid/src/bundles.mjs').matchAll(/^export (?:const|function) (\w+)/gm)].map(m => m[1])).toEqual(['US_STATE_FIPS']);
    const coverage = source('scripts/research/coverage-grid/src/coverage.mjs');
    expect(coverage).not.toMatch(/calculateReport|populationAreas|MAP_FILTER_PERIODS/);
    expect(source('scripts/research/coverage-grid/src/grid.mjs')).not.toMatch(/export function metres/);
  });
});

describe('CIV-5850: auditFeeds parseGtfsCsv reads through the shared parser', () => {
  it('trims values, strips the BOM and quoted headers, and keeps quoted commas, doubled quotes and a quoted newline', () => {
    const text = '\ufeff"route_id", route_short_name,route_long_name\n 1 ,"5","Queen, ""King"" car"\n2,,"Line\n2"\n';
    expect(parseGtfsCsv(text)).toEqual([
      { route_id: '1', route_short_name: '5', route_long_name: 'Queen, "King" car' },
      { route_id: '2', route_short_name: '', route_long_name: 'Line\n2' },
    ]);
  });
});
