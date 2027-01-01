/**
 * CIV-8092: Brampton's New Year's Eve service is in no timetable it published, and that one day stopped its whole trip record.
 * The day is left out by name. Every other day that doesn't match must still fail.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FeedCoverage } from '../live/live-gtfs-feeds';
import { dayMatch } from '../live/live-gtfs-for-window';
import { build } from '../live/live-trip-record';
import { dayLeftOut, leaveDaysOut, TRIP_RECORD_DAYS_LEFT_OUT } from '../live/tripRecordDaysLeftOut';
import { tripRecordKey } from '../../shared/liveTripRecord';

const feed: FeedCoverage = { key: 'NOW', dir: '/x', version: 'NOW', start: '20261201', end: '20270131' };
/** A day of 100 trips, `known` of them in the timetable. */
const day = (date: string, known: number) => {
  const live = new Set(Array.from({ length: 100 }, (_, i) => `t${i}`));
  return dayMatch(date, live, feed, new Map([['NOW', new Set([...live].slice(0, known))]]), 0.9);
};
const LISTED = '2026-12-31';

describe('the days left out of the trip record', () => {
  it('names only Brampton on December 31', () => {
    expect(TRIP_RECORD_DAYS_LEFT_OUT.map(d => [d.agency, d.date])).toEqual([['brampton', LISTED]]);
  });
  it('the listed day no longer fails, and says why', () => {
    const [before, listed, after] = leaveDaysOut('brampton', [day('2026-12-30', 100), day(LISTED, 1), day('2027-01-01', 100)]);
    expect(listed).toMatchObject({ problem: null, matched: 1, total: 100, leftOut: expect.stringContaining('CIV-8092') });
    for (const r of [before, after]) { expect(r.problem).toBeNull(); expect(r).not.toHaveProperty('leftOut'); }
  });
  it('any other day that does not match still fails, beside the listed one too', () => {
    const rows = leaveDaysOut('brampton', [day('2026-12-30', 1), day(LISTED, 1), day('2027-01-01', 89)]);
    expect(rows.filter(r => r.problem).map(r => r.date)).toEqual(['2026-12-30', '2027-01-01']);
  });
  it('the same day at another agency still fails', () => {
    const [r] = leaveDaysOut('grt', [day(LISTED, 1)]);
    expect(r.problem).toMatch(/below 90%/);
    expect(r).not.toHaveProperty('leftOut');
    expect(dayLeftOut('grt', LISTED)).toBeNull();
  });
  it('the listed day is saved as usual if a timetable turns up that matches it', () => {
    expect(leaveDaysOut('brampton', [day(LISTED, 100)])[0]).not.toHaveProperty('leftOut');
  });
});

it('the build writes no file for the day left out, and writes the days around it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trip-left-out-'));
  mkdirSync(join(dir, 'out'));
  const unmatched = ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'].map(date => ({ date, tripId: 'a', vehicleId: 'v', firstT: 1, lastT: 2 }));
  writeFileSync(join(dir, 'out', 'brampton-501-obs.json'), JSON.stringify({ schema: 2, agency: 'brampton', route: '501', runs: [], unmatched }));
  const run = (to: string, leftOut?: Set<string>) => build('brampton', join(dir, 'out'), join(dir, to), undefined, null, undefined, undefined, leftOut);
  expect((await run('all')).made).toBe(3);
  expect((await run('some', new Set(['2026-11-25']))).made).toBe(2);
  expect(existsSync(join(dir, 'some', tripRecordKey('brampton', '2026-11-25')))).toBe(false);
  expect(existsSync(join(dir, 'some', tripRecordKey('brampton', '2026-11-26')))).toBe(true);
});

it('only the trip record leaves days out: the Live reports read the same check without it', () => {
  const asks = (f: string) => readFileSync(f, 'utf8').includes('leave-days-out');
  expect(asks('scripts/live/live-trip-record.sh')).toBe(true);
  for (const f of ['scripts/live/liveArchiveAnalysis.ts', 'scripts/live/liveTtcAnalysis.ts', 'scripts/studio/studio-report.sh', '.github/workflows/live-report-refresh.yml']) expect(asks(f), f).toBe(false);
});
