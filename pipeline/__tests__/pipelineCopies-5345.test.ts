import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../pipelineTimeZone.js';
import { detectReferenceDate } from '../transit-calendar.js';
import { nearestDateForDayName } from '../representativeWeek.js';
import { weekdayServiceDaysByRouteDir } from '../terminalReadings.js';
import { computeLiveTripStopTimes } from '../live-polling-offsets.js';
import { interpolateUntimedStops } from '../transforms/interpolate-untimed-stops.js';
import { mdbDatasetsPageRequest, mdbRefreshTokenFromEnv, mdbTokenRequest } from '../mdbApi.js';
import { stopTimesByTripId } from '../stopTimesByTripId.js';
import { addDaysYmd, dateToYmd } from '../../shared/ymdDates.js';
import type { GtfsCalendar, GtfsCalendarDate, GtfsData, GtfsStopTime } from '../../types/gtfs.js';

// CIV-5345: pipeline copies folded into one source each. Every expected value below was computed from the code as it
// was BEFORE the fold (the old inline formula, the old local function, run on these inputs), so the fold changes no
// output. Not folded: historyBuildIdentitySplit.ts's buildDate (its year is the buildYear argument, not the date's
// year, so it is not the same formatter), and santafe-pickup-schedule.ts's group-by (not named by the item).
// The MDB helper's network functions are never called here: only its pure request builders, with fetch stubbed to fail.

const source = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');

const cal = (service_id: string, days: string, start_date: string, end_date: string): GtfsCalendar => {
  const on = (d: string) => (days.includes(d) ? '1' : '0');
  return {
    service_id,
    monday: on('mo'), tuesday: on('tu'), wednesday: on('we'), thursday: on('th'),
    friday: on('fr'), saturday: on('sa'), sunday: on('su'),
    start_date, end_date,
  };
};
const added = (service_id: string, date: string): GtfsCalendarDate => ({ service_id, date, exception_type: '1' });
const stopTime = (trip_id: string, stop_id: string, stop_sequence: string, arrival_time: string, departure_time = arrival_time): GtfsStopTime =>
  ({ trip_id, stop_id, stop_sequence, arrival_time, departure_time });

describe('local-time Date to YYYYMMDD: shared dateToYmd (same string as the old typed-out formatter)', () => {
  it.each([
    [new Date(2026, 0, 5), '20260105'],
    [new Date(2024, 1, 29, 23, 59, 59), '20240229'],
    [new Date(2026, 11, 31, 0, 0, 1), '20261231'],
    [new Date(2026, 9, 3, 12), '20261003'],
    [new Date(2026, 2, 8, 3, 30), '20260308'],
    [new Date(Number.NaN), 'NaNNaNNaN'],
  ])('%s', (date, expected) => {
    expect(dateToYmd(date)).toBe(expected);
  });

  it('addDaysYmd still steps across a month, a leap day and a year end', () => {
    expect(addDaysYmd('20240228', 1)).toBe('20240229');
    expect(addDaysYmd('20261231', 1)).toBe('20270101');
    expect(addDaysYmd('20260301', -1)).toBe('20260228');
  });

  it('representativeWeek: nearestDateForDayName', () => {
    expect(nearestDateForDayName('20260104', 'Monday')).toBe('20260105');
    expect(nearestDateForDayName('20260107', 'Sunday')).toBe('20260104');
    expect(nearestDateForDayName('20261231', 'Friday')).toBe('20270101');
    expect(nearestDateForDayName('20260301', 'Saturday')).toBe('20260228');
    expect(nearestDateForDayName('20260102', 'Tuesday')).toBe('20251230');
  });

  it('transit-calendar: detectReferenceDate fallbacks and midpoints', () => {
    const now = new Date(2026, 2, 9, 15, 30);
    // No calendar and no calendar_dates: the run's date.
    expect(detectReferenceDate([], [], undefined, now)).toBe('20260309');
    // No calendar, service added on two dates: the midpoint of the added dates.
    expect(detectReferenceDate([], [added('x', '20260301'), added('x', '20260401')], undefined, now)).toBe('20260316');
    // A calendar: the midpoint of the newest running period.
    const periods = [cal('a', 'mo,tu,we,th,fr', '20260105', '20260605'), cal('b', 'sa,su', '20260105', '20260605')];
    expect(detectReferenceDate(periods, [], undefined, now)).toBe('20260321');
    // A year-long calendar with additions clustered earlier: the additions' midpoint wins.
    const openEnded = [cal('a', 'mo,tu,we,th,fr', '20260105', '20991231'), cal('b', 'sa,su', '20260105', '20991231')];
    expect(detectReferenceDate(openEnded, [added('a', '20260401'), added('a', '20260429')], undefined, now)).toBe('20260415');
  });

  it('terminalReadings: weekdayServiceDaysByRouteDir reads calendar_dates removals by the same YYYYMMDD keys', () => {
    const removals: GtfsCalendarDate[] = [];
    for (let t = new Date(2026, 6, 16).getTime(); t <= new Date(2027, 0, 12).getTime(); t += 86400000) {
      const date = new Date(t);
      if (date.getDay() >= 1 && date.getDay() <= 3) removals.push({ service_id: 'wk', date: dateToYmd(date), exception_type: '2' });
    }
    const gtfs = {
      trips: Array.from({ length: 10 }, (_, i) => ({ route_id: 'r', service_id: 'wk', trip_id: `t${i}`, direction_id: '0' })),
      calendar: [cal('wk', 'mo,tu,we,th,fr', '20260101', '20271231')],
      calendarDates: removals,
    } as unknown as GtfsData;
    const active = new Map([['Thursday', new Set(['wk'])], ['Friday', new Set(['wk'])]]) as unknown as Parameters<typeof weekdayServiceDaysByRouteDir>[2];
    expect(weekdayServiceDaysByRouteDir(gtfs, '20261014', active).get('r::0')).toBe(2);
  });
});

describe('stop times by trip_id: one stopTimesByTripId (same groups and order as the old local copies)', () => {
  const rows = [
    stopTime('A', 's1', '1', '08:00:00'),
    stopTime('B', 's1', '1', '09:00:00'),
    stopTime('A', 's2', '2', '08:10:00'),
    stopTime('C', 's3', '1', '10:00:00'),
    stopTime('B', 's2', '2', '09:05:00'),
  ];

  it('groups rows by trip in first-seen order, each trip keeping its file order', () => {
    const grouped = stopTimesByTripId(rows);
    expect([...grouped.keys()]).toEqual(['A', 'B', 'C']);
    expect(grouped.get('A')!.map(st => st.stop_id)).toEqual(['s1', 's2']);
    expect(grouped.get('B')!.map(st => st.stop_id)).toEqual(['s1', 's2']);
    expect(grouped.get('C')!.map(st => st.stop_id)).toEqual(['s3']);
    expect(grouped.get('A')![0]).toBe(rows[0]);
  });

  it('an empty list gives an empty map', () => {
    expect(stopTimesByTripId([]).size).toBe(0);
  });

  it('live-polling-offsets: computeLiveTripStopTimes (old local group-by) keeps its output', () => {
    const gtfs = {
      calendar: [cal('wk', 'mo,tu,we,th,fr', '20260101', '20261231')],
      trips: [{ route_id: 'r1', service_id: 'wk', trip_id: 'A' }, { route_id: 'r1', service_id: 'wk', trip_id: 'B' }, { route_id: 'r2', service_id: 'wk', trip_id: 'C' }],
      stopTimes: [
        stopTime('A', 's1', '1', '08:00:00'),
        stopTime('B', 's1', '1', '', '09:00:00'),
        stopTime('A', 's2', '2', '08:10:00'),
        stopTime('C', 's1', '1', '10:00:00'),
        stopTime('B', 's2', '2', '09:05:30'),
      ],
    } as unknown as GtfsData;
    expect(computeLiveTripStopTimes(gtfs, { routeIds: ['r1'] })).toEqual({
      A: { s1: 28800, s2: 29400 },
      B: { s1: 32400, s2: 32730 },
    });
  });

  it('interpolate-untimed-stops: a blank stop between two timed ones is filled by stop order', () => {
    const gtfs = {
      stopTimes: [
        stopTime('A', 's1', '1', '08:00:00'),
        stopTime('A', 's2', '2', '', ''),
        stopTime('A', 's3', '3', '08:20:00'),
        stopTime('B', 's1', '1', '09:00:00'),
      ],
    } as unknown as GtfsData;
    const out = interpolateUntimedStops(gtfs);
    expect(out.filled).toBe(1);
    expect(out.gtfs.stopTimes.map(st => st.departure_time)).toEqual(['08:00:00', '08:10:00', '08:20:00', '09:00:00']);
  });
});

describe('Mobility Database API: pure request builders (the network functions are not called)', () => {
  beforeEach(() => { vi.stubGlobal('fetch', () => { throw new Error('the test must not touch the network'); }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('the token exchange is a JSON POST of the refresh token', () => {
    expect(mdbTokenRequest('abc')).toEqual({
      url: 'https://api.mobilitydatabase.org/v1/tokens',
      init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"refresh_token":"abc"}' },
    });
  });

  it('the datasets read pages 100 at a time with a bearer token', () => {
    expect(mdbDatasetsPageRequest('mdb-724', 'tok', 0)).toEqual({
      url: 'https://api.mobilitydatabase.org/v1/gtfs_feeds/mdb-724/datasets?limit=100&offset=0',
      init: { headers: { Authorization: 'Bearer tok' } },
    });
    expect(mdbDatasetsPageRequest('mdb-724', 'tok', 200).url).toBe('https://api.mobilitydatabase.org/v1/gtfs_feeds/mdb-724/datasets?limit=100&offset=200');
  });

  it('a missing MDB_REFRESH_TOKEN throws the old message; a set one is returned', () => {
    expect(() => mdbRefreshTokenFromEnv({})).toThrow('Missing MDB_REFRESH_TOKEN in .env.local');
    expect(() => mdbRefreshTokenFromEnv({ MDB_REFRESH_TOKEN: '' })).toThrow('Missing MDB_REFRESH_TOKEN in .env.local');
    expect(mdbRefreshTokenFromEnv({ MDB_REFRESH_TOKEN: 'r' })).toBe('r');
  });
});

describe('the folded copies are gone from their files', () => {
  const FORMATTER = /getMonth\(\) \+ 1\)\.padStart/;
  it.each(['transit-calendar.ts', 'serviceWeek.ts', 'representativeWeek.ts', 'terminalReadings.ts'])('%s has no typed-out YYYYMMDD formatter', file => {
    expect(source(file)).not.toMatch(FORMATTER);
  });

  it.each(['backfill-mdb-history.ts', 'history-v2-fetch-pinned.ts', 'find-mdb-feed.ts'])('%s reads the MDB token exchange from mdbApi', file => {
    const src = source(file);
    expect(src).toMatch(/from '\.\/mdbApi\.js'/);
    expect(src).not.toMatch(/\/tokens/);
    expect(src).not.toMatch(/refresh_token/);
  });

  it.each(['trip-duration.ts', 'live-polling-offsets.ts', 'preprocess/merge-terminal-bays.ts', 'transforms/wvu-prt-line.ts', 'transforms/interpolate-untimed-stops.ts'])('%s reads the shared stopTimesByTripId', file => {
    expect(source(file)).toMatch(/from '(?:\.\.?\/)+stopTimesByTripId\.js'/);
  });
});
