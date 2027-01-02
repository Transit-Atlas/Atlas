/**
 * CIV-6543: one day that didn't match the timetable stopped an agency's whole daily Live build. That day is now left out of both sides
 * (the trips that ran and the trips scheduled), the other days build, and the answers say which day was left out and why.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { LiveV3 } from '../../shared/liveDashboard';
import { routeReliability } from '../../shared/liveReliability';
import { leftOutReason, notMatchedReason } from '../../shared/liveWording';
import { daysAfter } from '../../shared/routeMetrics';
import { leftOutDaysOf } from '../../mcp/liveTools';
import { analyseArchivedAgency, matchReportFile } from '../live/liveArchiveAnalysis';
import { windowStops, type WindowDayMatch } from '../live/live-gtfs-for-window';
import { daysToNote } from '../live/tripRecordFailure';
import { acceptStudioLiveBuild, goodDaysByWeek, outcomeCounts } from '../studioLiveRun';

/** 15 days, Monday, November 16 to Monday, November 30; the first is only partly recorded. This week is November 24 to 30. */
const DAYS = Array.from({ length: 15 }, (_, i) => daysAfter('2026-11-16', i)), LAST = '2026-11-30';
const STOPS = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000], lon = (m: number) => -63.6 + m / 79_300;
const HOURS = [8, 9, 10, 11, 12, 13, 14, 15];
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
const row = (date: string, problem: string | null): WindowDayMatch => ({ date, feed: 'NOW', matched: problem ? 1 : 8, total: 8, share: problem ? 0.125 : 1, problem, others: [] });

/**
 * The daily build with its own scripts, the two downloads stubbed. On a day in `bad` seven of the eight buses give trip numbers the timetable
 * doesn't have. `gone`: days with no recording at all, the day taken out by hand.
 */
function build(bad: string[], gone: string[] = [], tell = true) {
  const work = mkdtempSync(join(tmpdir(), 'live-6543-')), archive = join(work, 'archive-halifax'), feed = join(work, 'gtfs/candidates/halifax-feeds/now');
  for (const d of [archive, feed]) mkdirSync(d, { recursive: true });
  const put = (file: string, rows: string[]) => writeFileSync(join(feed, `${file}.txt`), rows.join('\n') + '\n');
  put('routes', ['route_id,route_short_name,route_long_name,route_type', '7,7,Seven,3']);
  put('stops', ['stop_id,stop_name,stop_lat,stop_lon', ...STOPS.map((m, i) => `s${i},Stop ${i},44.65,${lon(m)}`)]);
  put('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...STOPS.map((m, i) => `sh,44.65,${lon(m)},${i}`)]);
  put('calendar_dates', ['service_id,date,exception_type', ...DAYS.map(d => `all,${d.replaceAll('-', '')},1`)]);
  put('feed_info', ['feed_publisher_name,feed_version', 'X,one']);
  put('trips', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', ...HOURS.map(h => `7,all,t${h},Downtown,0,sh`)]);
  put('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...HOURS.flatMap(h => STOPS.map((_, i) => `t${h},${clock(h * 60 + 2 * i)},${clock(h * 60 + 2 * i)},s${i},${i}`))]);
  DAYS.forEach((day, n) => {
    if (gone.includes(day)) return;
    // Each day runs later than the one before, so a day counted by mistake changes the figures. One bus is missing on even days.
    // The recorder still looks every minute while it is missing, so the day is a good one.
    const lines = HOURS.flatMap(h => Array.from({ length: 16 }, (_, i) => {
      const ts = Date.parse(`${day}T04:00:00Z`) / 1000 + (h * 60 + n) * 60 + i * 60, here = h !== 12 || n % 2;
      return JSON.stringify({ ts, v: here ? [[`b${h}`, bad.includes(day) && h > 8 ? `x${h}` : `t${h}`, 44.65, lon(Math.min(7000, i * 500)), ts]] : [] });
    }));
    const at = (min: number) => Date.parse(`${day}T04:00:00Z`) / 1000 + min * 60;
    writeFileSync(join(archive, `7-${day}.jsonl`), [...lines, JSON.stringify({ ts: at(18 * 60), v: [] })].join('\n'));
    // The rest of the feed, every minute, so the time between buses isn't read as the recorder being down. Its name keeps it from being analysed.
    writeFileSync(join(archive, `rest_-${day}.jsonl`), Array.from({ length: 11 * 60 }, (_, i) => JSON.stringify({ ts: at(7 * 60 + i), v: [['r', 'r', 44.7, -63.6, at(7 * 60 + i)]] })).join('\n'));
  });
  const run = (script: string, args: string[]): boolean => {
    if (script.endsWith('live-fetch-archive.ts')) return true;
    if (script.endsWith('live-gtfs-for-window.ts')) {
      const rows = DAYS.map(d => row(d, tell && bad.includes(d) ? 'below 90%' : null));
      writeFileSync(matchReportFile(work, 'halifax'), JSON.stringify({ days: rows }));
      return !windowStops(rows, args.includes('--skip-bad-days'));
    }
    execFileSync('npx', ['tsx', script, ...args], { stdio: 'pipe', env: { ...process.env, LIVE_DATA: work } });
    return true;
  };
  return analyseArchivedAgency('halifax', { work, days: 15, run }).routes.get('7')!.v3!;
}
/** A week's figures without the lists of days. */
const figures = (w: NonNullable<LiveV3['weekly']>['thisWeek']) => ({ ...w, dates: undefined });

describe.each([['in this week', '2026-11-26', 'thisWeek'], ['in last week', '2026-11-19', 'lastWeek'], ['the newest', LAST, 'thisWeek']] as const)('one bad day, %s', (_, bad, week) => {
  let left: LiveV3, byHand: LiveV3, counted: LiveV3;
  beforeAll(() => { left = build([bad]); byHand = build([], [bad]); counted = build([bad], [], false); }, 180_000);

  it('the build goes ahead and the day is named as left out', () => {
    expect(left.weekly![week].dates).toContain(bad);
    expect(left.weekly![week].healthyDates).toHaveLength(6);
    expect(left.weekly!.notMatched).toEqual([bad]);
    expect(left.window.goodDates).not.toContain(bad);
    expect(acceptStudioLiveBuild(goodDaysByWeek([left]), { lastWeekGoodDays: 7 })).toBe(true);
  });
  it('the day counts in neither the trips that ran nor the trips scheduled', () => {
    const d = left.weekly![week].delivered!;
    expect(d.seen + d.notSeen + d.unknown).toBe(6 * HOURS.length);
    expect(left.daily![bad]).toMatchObject({ healthy: false, late: null, delivered: null });
    // The fixture can fail: with the day counted, its seven unknown buses read as trips not run or not known.
    expect(counted.weekly![week].delivered).not.toEqual(d);
  });
  it('the figures are those with the day taken out by hand', () => {
    if (bad === LAST) {
      // Without it the weeks would end a day sooner, so the days are compared one by one.
      for (const day of DAYS.slice(1, -1)) expect(left.daily![day], day).toEqual(byHand.daily![day]);
      return;
    }
    expect(figures(left.weekly!.thisWeek)).toEqual(figures(byHand.weekly!.thisWeek));
    expect(figures(left.weekly!.lastWeek)).toEqual(figures(byHand.weekly!.lastWeek));
    expect(left.adherence).toEqual(byHand.adherence);
    expect(left.bunching).toEqual(byHand.bunching);
    expect(left.totals.goodRuns).toBe(byHand.totals.goodRuns);
  });
  it('an answer says which day and why', () => {
    const answer = leftOutDaysOf(routeReliability(left).leftOut);
    expect(answer.leftOutDays).toMatch(/^Excluding Nov \d+$/);
    expect(answer.daysNotMatched).toBe(`These figures leave out November ${Number(bad.slice(-2))}: that day's trips didn't match the timetable Atlas has.`);
  });
});

it('three good days and four bad ones keep the last build', () => {
  const v3 = build(DAYS.slice(-4));
  expect(v3.weekly!.thisWeek.healthyDates).toHaveLength(3);
  expect(acceptStudioLiveBuild(goodDaysByWeek([v3]), { lastWeekGoodDays: 7 })).toBe(false);
  expect(acceptStudioLiveBuild(goodDaysByWeek([v3]), null)).toBe(false);
}, 60_000);

it('a window where no day matches still stops the build', () => {
  expect(() => build(DAYS)).toThrow('timetables');
});

describe('the words', () => {
  it('name one day, several, and a day with gaps apart', () => {
    expect(notMatchedReason(['2026-12-31'])).toBe('These figures leave out December 31: that day’s trips didn’t match the schedule Atlas has');
    expect(notMatchedReason(['2027-01-01', '2026-12-31'])).toBe('These figures leave out December 31 and January 1: those days’ trips didn’t match the schedule Atlas has');
    expect(leftOutReason(['2026-12-31'], ['2026-12-31'])).toBe(notMatchedReason(['2026-12-31']));
    expect(leftOutReason(['2026-12-29', '2026-12-31'], ['2026-12-31'])).toBe(`Dec 29 left out because of gaps in the recordings that day. ${notMatchedReason(['2026-12-31'])}`);
    expect(leftOutDaysOf({ thisWeek: ['2026-12-29'], lastWeek: [] })).toEqual({ leftOutDays: 'Excluding Dec 29' });
  });
});

describe('who is told', () => {
  it("the private note gets the trip record's own line, and not for a day already listed", () => {
    expect(daysToNote('grt', [row('2026-11-25', 'below 90%'), row('2026-11-26', null)])).toEqual([expect.stringMatching(/^grt 2026-11-25: /)]);
    expect(daysToNote('brampton', [row('2026-12-31', 'below 90%')])).toEqual([]);
    const title = 'tell-private-note.ts "Live trip record, day not saved" --each';
    for (const f of ['studio-live-refresh', 'live-trip-record']) expect(readFileSync(`.github/workflows/${f}.yml`, 'utf8')).toContain(title);
  });
  it('the public log of the MCP files step counts outcomes and names no agency', () => {
    const lines = outcomeCounts(['grt: built (12 routes)', 'miway: built (60 routes)', 'halifax: failed: timetables (live-gtfs-window: 3 day(s) halifax)', 'kingston: failed: size: kingston-lines.json over', 'yrt: too few days (2 good)']);
    expect(lines).toEqual(['built: 2', 'failed: size: 1', 'failed: timetables: 1', 'too few days: 1']);
    expect(readFileSync('mcp/releaseLivePrivate.ts', 'utf8')).not.toMatch(/console\.log\([^\n]*(slug|\$\{r\})/);
  });
});
