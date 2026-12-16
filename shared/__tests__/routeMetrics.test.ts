import { describe, expect, it } from 'vitest';
import { adherenceReport, delayBuildup, stopDelayStats, type RunDelays } from '../stopDelay';
import { headwayBandStat } from '../segmentDelay';
import { stopBunching, stopGapsRow } from '../bunching';
import { dayHealth, delivered, deliveredByHourDirection, goodDates, goodDayTotals, limitCounts, snapshotsPerDate, HEALTHY_DAY_SHARE, MIN_SAME_TYPE_DAYS, keepGoodDays, runTimeStat, tripOutcomeOf, weekSplit, type RunTimeRow, type TripOutcome } from '../routeMetrics';

const row = (sched: number, actual: number): RunTimeRow => ({ date: 'd', directionId: 0, startHour: 8, schedSec: sched * 60, actualSec: actual * 60 });

describe('runTimeStat', () => {
  it('gives scheduled, typical, 1-in-10 and the difference in minutes', () => {
    const rows = [...Array(9).fill(0).map(() => row(22, 27)), row(22, 34)];
    expect(runTimeStat(rows)).toMatchObject({ n: 10, scheduledMin: 22, typicalMin: 27, overMin: 5 });
    expect(runTimeStat(rows)!.p90Min).toBeGreaterThanOrEqual(27);
    expect(runTimeStat([])).toBeNull();
  });
});

describe('tripOutcomeOf (CIV-4235)', () => {
  const gpsOnly = ['timing_gap', 'joined_late', 'stopped_reporting'];
  it('counts a trip that only sent GPS reports as run by default (every agency but the TTC)', () => {
    expect(tripOutcomeOf(gpsOnly)).toBe('seen');
    expect(tripOutcomeOf(['ran', 'timing_gap'])).toBe('seen');
  });
  it('with the TTC setting, counts a trip as run only after a timed stop', () => {
    expect(tripOutcomeOf(['timing_gap', 'joined_late', 'stopped_reporting', 'stopped_reporting'], { needsTimedStop: true })).toBe('not_seen');
    expect(tripOutcomeOf(['timing_gap', 'ran', 'stopped_reporting'], { needsTimedStop: true })).toBe('seen');
    // No timed stop while the feed was down along the trip: unknown, not missed.
    expect(tripOutcomeOf(['timing_gap', 'feed_gap', 'feed_gap'], { needsTimedStop: true })).toBe('unknown');
  });
  it('with the TTC setting, also counts a trip whose vehicle covered at least half its route (Ryan\'s pick)', () => {
    // 504 Nov 1-16 sample: a 504C replacement bus reporting along most of its trip with no timed stop ran.
    expect(tripOutcomeOf(['timing_gap', 'timing_gap', 'timing_gap', 'stopped_reporting'], { needsTimedStop: true })).toBe('seen');
    // Exactly half counts.
    expect(tripOutcomeOf(['joined_late', 'joined_late', 'timing_gap', 'timing_gap'], { needsTimedStop: true })).toBe('seen');
    // A bus that only pinged near one end (out of service, deadheading) did not run the trip.
    expect(tripOutcomeOf(['timing_gap', 'stopped_reporting', 'stopped_reporting', 'stopped_reporting', 'stopped_reporting'], { needsTimedStop: true })).toBe('not_seen');
    // Under half, with the feed down along the rest: unknown.
    expect(tripOutcomeOf(['timing_gap', 'feed_gap', 'feed_gap', 'feed_gap'], { needsTimedStop: true })).toBe('unknown');
  });
  it('leaves never-reported and unknown trips as they were either way', () => {
    for (const needsTimedStop of [false, true]) {
      expect(tripOutcomeOf(['not_seen', 'not_seen'], { needsTimedStop })).toBe('not_seen');
      expect(tripOutcomeOf(['feed_gap', 'unlisted_cover'], { needsTimedStop })).toBe('unknown');
    }
  });
  it('counts a trip whose bus never got on the route as not seen, for every agency', () => {
    const neverOnRoute = Array(12).fill('off_route');
    expect(tripOutcomeOf(neverOnRoute)).toBe('not_seen');
    // The TTC already read it this way through its timed-stop setting, so its result does not move.
    expect(tripOutcomeOf(neverOnRoute, { needsTimedStop: true })).toBe('not_seen');
    // A bus on the route somewhere still counts as before, detour stops included.
    expect(tripOutcomeOf(['off_route', 'timing_gap', 'ran'])).toBe('seen');
    expect(tripOutcomeOf(['off_route', 'timing_gap', 'ran'], { needsTimedStop: true })).toBe('seen');
  });
});

describe('delivered', () => {
  const o = (outcome: TripOutcome['outcome']): TripOutcome => ({ date: 'd', directionId: 0, outcome });
  it('counts only trips we can judge: unknown trips (data gaps) are not missed trips', () => {
    expect(delivered([o('seen'), o('seen'), o('seen'), o('not_seen'), o('unknown'), o('unknown')])).toEqual({ seen: 3, notSeen: 1, unknown: 2, share: 0.75 });
    expect(delivered([o('unknown')]).share).toBeNull();
  });
});

describe('day health and the two weeks', () => {
  it('marks a day with too few snapshots unhealthy and splits the last 14 dates into two weeks', () => {
    const dates = Array.from({ length: 14 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
    const counts = new Map(dates.map(d => [d, d === '2026-10-12' ? 400 : 1400]));
    const health = dayHealth(counts);
    expect(health.find(h => h.date === '2026-10-12')!.healthy).toBe(false);
    const w = weekSplit(dates, health);
    expect(w.thisWeek).toHaveLength(7);
    expect(w.lastWeek[0]).toBe('2026-10-01');
    expect(w.thisHealthy).not.toContain('2026-10-12');
    expect(w.lastHealthy).toHaveLength(7);
  });
});

describe('good days only (CIV-318)', () => {
  const window = ['2026-10-10', '2026-10-11', '2026-10-12', '2026-10-13'];
  const health = dayHealth(new Map(window.map(d => [d, d === '2026-10-12' ? 300 : 1400])));
  const good = new Set(goodDates(window, health));

  it('lists the window dates that are healthy, in order, and leaves the window itself alone', () => {
    expect(goodDates(window, health)).toEqual(['2026-10-10', '2026-10-11', '2026-10-13']);
    expect(window).toHaveLength(4);
    expect(goodDates(window, dayHealth(new Map(window.map(d => [d, 0]))))).toEqual([]);
  });

  it('keeps the input rows intact, so per-day tables still hold every day', () => {
    const rows = window.map(date => ({ date }));
    expect(keepGoodDays(rows, good).map(r => r.date)).toEqual(['2026-10-10', '2026-10-11', '2026-10-13']);
    expect(rows).toHaveLength(4);
  });

  const run = (date: string, delayMin: number, hour = 8): RunDelays => ({ date, directionId: 0, tripId: `${date}-${delayMin}`, stops: [{ stopId: 'A', t: 0, hour, delaySec: delayMin * 60 }] });
  // 30 on-time runs on each good day, and the bad day is all very late.
  const runs = window.flatMap(d => Array.from({ length: 30 }, () => run(d, d === '2026-10-12' ? 20 : 0)));

  it('the trip count and stop departures leave the bad day out (CIV-910)', () => {
    // 30 runs a day over 4 days, one stop each; Oct 12 is the bad day.
    expect(goodDayTotals(runs, good)).toEqual({ runs: 90, stopPassages: 90 });
    const twoStops = runs.map(r => ({ ...r, stops: [...r.stops, ...r.stops] }));
    expect(goodDayTotals(twoStops, good)).toEqual({ runs: 90, stopPassages: 180 });
    expect(goodDayTotals(runs, new Set(window))).toEqual({ runs: 120, stopPassages: 120 });
    expect(runs).toHaveLength(120);
  });

  it('the unscheduled-trips, mismatched-trip-numbers and near-a-limit shares leave the bad day out (CIV-910)', () => {
    // Good days: 30 timetabled runs leaving on time, 1 unscheduled run each, 1 run matched to another slot on Oct 10.
    // The bad day (Oct 12): 30 runs leaving 5 min late (near the 5.5-min limit), 30 unscheduled runs, 2 of another service,
    // 5 runs matched to another slot and 10 left out.
    const starts = window.flatMap(d => Array.from({ length: 30 }, () => ({ date: d, stops: [{ tripStart: true, delaySec: (d === '2026-10-12' ? 5 : 0) * 60 }] })));
    const leftOut = window.flatMap(d => [
      ...Array.from({ length: d === '2026-10-12' ? 30 : 1 }, () => ({ date: d, reason: 'no_timetable_trip' as const })),
      ...(d === '2026-10-12' ? [{ date: d, reason: 'excluded' as const }, { date: d, reason: 'excluded' as const }] : []),
    ]);
    const swaps = [
      { date: '2026-10-10', outcome: 'reassigned' as const },
      ...Array.from({ length: 5 }, () => ({ date: '2026-10-12', outcome: 'reassigned' as const })),
      ...Array.from({ length: 10 }, () => ({ date: '2026-10-12', outcome: 'dropped' as const })),
    ];
    const input = { leftOut, kept: starts.map(r => r.date), swaps, runs: starts };
    const limits = { earlyAtOrBelowMin: -1.5, lateAtOrAboveMin: 5.5, withinMin: 0.75 };
    expect(limitCounts(input, good, limits)).toEqual({ noTimetableTrip: 3, excluded: 0, kept: 90, reassigned: 1, dropped: 0, farOff: 0, otherDay: 0, swapRate: 1 / 90, nearCutoffShare: 0 });
    // Over every day, the bad day moves all three shares.
    expect(limitCounts(input, new Set(window), limits)).toEqual({ noTimetableTrip: 33, excluded: 2, kept: 120, reassigned: 6, dropped: 10, farOff: 0, otherDay: 0, swapRate: 16 / 130, nearCutoffShare: 0.25 });
  });

  it('CIV-5312: a run far off its own trip that fits no other trip is no swap; it stays on its own trip', () => {
    const runs = Array.from({ length: 100 }, () => ({ date: '2026-10-10', stops: [{ tripStart: true, delaySec: 0 }] }));
    const swaps = [
      ...Array.from({ length: 3 }, () => ({ date: '2026-10-10', outcome: 'reassigned' as const })),
      ...Array.from({ length: 12 }, () => ({ date: '2026-10-10', outcome: 'far_off' as const })),
      ...Array.from({ length: 4 }, () => ({ date: '2026-10-10', outcome: 'other_day' as const })),
    ];
    const c = limitCounts({ leftOut: [], kept: runs.map(r => r.date), swaps, runs }, new Set(['2026-10-10']), { earlyAtOrBelowMin: -1.5, lateAtOrAboveMin: 5.5, withinMin: 0.75 });
    expect(c).toMatchObject({ reassigned: 3, dropped: 0, farOff: 12, otherDay: 4, swapRate: 3 / 100 });
  });

  it('worst stops and a direction late share: the bad day is excluded and the result is the hand-computed value', () => {
    const all = stopDelayStats(runs)[0];
    expect(all.n).toBe(120);
    expect(all.lateShare).toBeCloseTo(0.25);
    const goodOnly = stopDelayStats(keepGoodDays(runs, good))[0];
    expect(goodOnly.n).toBe(90);
    expect(goodOnly.lateShare).toBe(0);
    expect(goodOnly.medianMin).toBe(0);
    expect(adherenceReport(keepGoodDays(runs, good)).byDirection['0']).toMatchObject({ n: 90, late: 0 });
    expect(adherenceReport(runs).byDirection['0']).toMatchObject({ n: 120, late: 30 });
  });

  it('run time by hour: only good days feed the typical time', () => {
    const rows: RunTimeRow[] = window.flatMap(date => Array.from({ length: 10 }, () => ({ date, directionId: 0, startHour: 8, schedSec: 1200, actualSec: date === '2026-10-12' ? 3000 : 1500 })));
    expect(runTimeStat(rows)!.typicalMin).toBe(25);
    const kept = keepGoodDays(rows, good);
    expect(kept).toHaveLength(30);
    expect(runTimeStat(kept)).toMatchObject({ n: 30, typicalMin: 25, overMin: 5 });
    expect(runTimeStat(rows)!.p90Min).toBe(50);
    expect(runTimeStat(kept)!.p90Min).toBe(25);
  });

  it('bunching and extra wait: gap windows of the bad day are dropped', () => {
    const w = (date: string, gap: number) => ({ date, actualGaps: [gap, gap, gap], scheduledGaps: [600, 600, 600] });
    const wins = [w('2026-10-10', 600), w('2026-10-11', 600), w('2026-10-12', 60), w('2026-10-13', 600)];
    expect(stopBunching('A', wins).n).toBe(12);
    expect(stopBunching('A', wins).bunchedShare).toBeCloseTo(0.25);
    const kept = keepGoodDays(wins, good);
    expect(stopBunching('A', kept)).toMatchObject({ n: 9, bunchedShare: 0 });
    expect(headwayBandStat(kept)!.gaps).toBe(9);
    expect(headwayBandStat(kept)!.excessWaitSec).toBeCloseTo(0);
  });

  it('where delays build up: the bad day\'s added delay is excluded', () => {
    // Each run passes A then B. Good days add nothing between them; the bad day adds 10 min.
    const ab = (date: string, i: number): RunDelays => {
      const add = date === '2026-10-12' ? 600 : 0;
      return { date, directionId: 0, tripId: `${date}-${i}`, stops: [{ stopId: 'A', t: 0, hour: 8, delaySec: 0 }, { stopId: 'B', t: 60, hour: 8, delaySec: add }] };
    };
    const abRuns = window.flatMap(d => Array.from({ length: 30 }, (_, i) => ab(d, i)));
    const order = new Map([[0, ['A', 'B']]]);
    const all = delayBuildup(abRuns, order)[0].stretches[0];
    expect(all).toMatchObject({ n: 120 });
    expect(all.addedShare).toBeCloseTo(0.25);
    const goodOnly = delayBuildup(keepGoodDays(abRuns, good), order)[0].stretches[0];
    expect(goodOnly).toMatchObject({ n: 90, addedShare: 0, medianAddedMin: 0, p90DelayMin: 0 });
  });

  it('gaps through the day chart: only the good days\' gaps are plotted', () => {
    const dayStart = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000;
    // 12 gaps a day at 08:00-08:55; the bad day's gaps are all 60 s.
    const w = (date: string) => ({ date, actualGaps: Array(12).fill(date === '2026-10-12' ? 60 : 600), scheduledGaps: [600, 600, 600], actualAt: Array.from({ length: 12 }, (_, i) => dayStart(date) + 8 * 3600 + i * 300) });
    const wins = window.map(w);
    const row = stopGapsRow(wins, good, dayStart)!;
    expect(row.g).toHaveLength(36);
    expect(row.g.every(g => g === 600)).toBe(true);
    expect(row.s.every(s => s === 600)).toBe(true);
    expect(row.m[0]).toBe(480);
    // Every day counted would have plotted the bad day's 60 s gaps too.
    expect(stopGapsRow(wins, new Set(window), dayStart)!.g.filter(g => g === 60)).toHaveLength(12);
    // Below MIN_GAPS on good days alone: no row, even though all days together would have enough.
    expect(stopGapsRow(wins.slice(0, 3), new Set(['2026-10-10', '2026-10-11']), dayStart)).toBeNull();
  });
});


describe('good days: one count, one yardstick (CIV-318 follow-up)', () => {
  const ts = (day: number, i: number) => Date.UTC(2026, 9, day) / 1000 + i * 60;
  const dateOf = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
  /** A day of `n` snapshots a minute apart; `quiet` of them have no vehicles. */
  const day = (d: number, n: number, quiet: number) => Array.from({ length: n }, (_, i) => ({ ts: ts(d, i), vehicles: i < quiet ? 0 : 3 }));

  it('counts a snapshot with no vehicles the same whether the file has an empty line for it or no line', () => {
    const withEmpty = snapshotsPerDate(day(2, 1400, 200), dateOf);       // older format: empty lines kept
    const without = snapshotsPerDate(day(2, 1400, 200).filter(x => x.vehicles > 0), dateOf); // newer format: left out
    expect(withEmpty).toEqual(without);
    expect(withEmpty.get('2026-10-02')).toBe(1200);
  });
  it('counts a timestamp once, and leaves out snapshots outside the days to judge', () => {
    const dup = [{ ts: ts(2, 0), vehicles: 2 }, { ts: ts(2, 0), vehicles: 2 }, { ts: ts(3, 0), vehicles: 1 }];
    expect(snapshotsPerDate(dup, t => (dateOf(t) === '2026-10-03' ? null : dateOf(t)))).toEqual(new Map([['2026-10-02', 1]]));
  });
  it('CIV-3866: counts minutes covered, so once-a-minute days stay good beside every-30-seconds days', () => {
    const halfMinute = (d: number, n: number) => Array.from({ length: n }, (_, i) => ({ ts: ts(d, 0) + i * 30, vehicles: 3 }));
    // Oct 2-4 recorded once a minute (1,440), Oct 5-9 every 30 s (2,880 snapshots, the same 1,440 minutes).
    const snaps = [...day(2, 1440, 0), ...day(3, 1440, 0), ...day(4, 1440, 0), ...[5, 6, 7, 8, 9].flatMap(d => halfMinute(d, 2880))];
    const counts = snapshotsPerDate(snaps, dateOf);
    expect([...counts.values()].every(n => n === 1440)).toBe(true);
    expect(dayHealth(counts).every(h => h.healthy)).toBe(true);
    // A 30-second day with a 4-hour hole still fails: 1,200 of 1,440 minutes is under 90%.
    const holed = [...snaps.filter(s => dateOf(s.ts) !== '2026-10-07'), ...halfMinute(7, 2880).filter((_, i) => i >= 480)];
    expect(dayHealth(snapshotsPerDate(holed, dateOf)).find(h => h.date === '2026-10-07')!.healthy).toBe(false);
  });
  it('gives a day list that mixes the two formats the same verdict as the same list in one format', () => {
    // Oct 2-3 written with empty lines (1300 real + 140 empty), Oct 9-10 without: the real counts are equal.
    const mixed = [...day(2, 1440, 140), ...day(3, 1440, 140), ...day(9, 1300, 0), ...day(10, 1300, 0)];
    const oneFormat = mixed.filter(x => x.vehicles > 0);
    const verdict = (s: typeof mixed) => dayHealth(snapshotsPerDate(s, dateOf)).map(h => [h.date, h.healthy]);
    expect(verdict(mixed)).toEqual(verdict(oneFormat));
    expect(verdict(mixed).every(([, ok]) => ok)).toBe(true); // counting empty lines as snapshots would have failed Oct 9-10 against 1440
  });
  it('holds a day to the median of the OTHER days of its own type: a Sunday is judged against Sundays', () => {
    const type = (d: string) => (['2026-10-04', '2026-10-11', '2026-10-18'].includes(d) ? 'sunday' : 'weekday');
    const counts = new Map<string, number>([
      ['2026-10-01', 1400], ['2026-10-02', 1400], ['2026-10-05', 1400], ['2026-10-06', 1400],
      ['2026-10-04', 900], ['2026-10-11', 880], ['2026-10-18', 890], // Sundays have fewer snapshots (service starts later)
    ]);
    const bySunday = Object.fromEntries(dayHealth(counts, type).map(h => [h.date, h.healthy]));
    expect(bySunday['2026-10-11']).toBe(true);
    expect(dayHealth(counts).find(h => h.date === '2026-10-11')!.healthy).toBe(false); // one yardstick for everything fails it
  });
  it('still fails a day with real gaps against its own type', () => {
    const type = (d: string) => (d.endsWith('-04') || d.endsWith('-11') || d.endsWith('-18') ? 'sunday' : 'weekday');
    const counts = new Map<string, number>([['2026-10-04', 900], ['2026-10-11', 500], ['2026-10-18', 905], ['2026-10-05', 1400], ['2026-10-06', 1400]]);
    expect(Object.fromEntries(dayHealth(counts, type).map(h => [h.date, h.healthy]))['2026-10-11']).toBe(false);
  });
  it('passes at exactly 90% of the typical day and fails just under it', () => {
    expect(HEALTHY_DAY_SHARE).toBe(0.9);
    const ok = new Map([['a', 1000], ['b', 1000], ['c', 1000], ['d', 900]]);
    const under = new Map([['a', 1000], ['b', 1000], ['c', 1000], ['d', 899]]);
    expect(dayHealth(ok).find(h => h.date === 'd')!.healthy).toBe(true);
    expect(dayHealth(under).find(h => h.date === 'd')!.healthy).toBe(false);
  });
  it('holds a weekend day to the one other of its type in the window, and falls back to every other day only with none (CIV-5083)', () => {
    expect(MIN_SAME_TYPE_DAYS).toBe(1);
    const type = (d: string) => (d.startsWith('sun') ? 'sunday' : 'weekday');
    // TTC 504, Nov 25 to Dec 10: two Sundays a little under 84% of a weekday's minutes, as its Sunday service starts later.
    const pair = Object.fromEntries(dayHealth(new Map([['mon', 1410], ['tue', 1410], ['wed', 1410], ['sun1', 1177], ['sun2', 1174]]), type).map(x => [x.date, x.healthy]));
    expect(pair).toMatchObject({ sun1: true, sun2: true });
    // A real outage still fails against the other Sunday.
    const h = Object.fromEntries(dayHealth(new Map([['mon', 1400], ['tue', 1400], ['wed', 1400], ['sun1', 600], ['sun2', 1300]]), type).map(x => [x.date, x.healthy]));
    expect(h.sun1).toBe(false);
    expect(h.sun2).toBe(true);
    // A Sunday with no other Sunday is held to every other day.
    const lone = Object.fromEntries(dayHealth(new Map([['mon', 1400], ['tue', 1400], ['sun1', 1100]]), type).map(x => [x.date, x.healthy]));
    expect(lone.sun1).toBe(false);
  });
  it('a single day is healthy when it has any snapshots, and an empty list gives nothing', () => {
    expect(dayHealth(new Map([['a', 5]]))[0].healthy).toBe(true);
    expect(dayHealth(new Map([['a', 0]]))[0].healthy).toBe(false);
    expect(dayHealth(new Map())).toEqual([]);
  });
});

describe('deliveredByHourDirection (CIV-5242)', () => {
  it('splits trips by start hour and direction, leaving out trips that cannot be judged', () => {
    const o = (startHour: number, directionId: number, outcome: 'seen' | 'not_seen' | 'unknown') => ({ date: '2026-12-08', startHour, directionId, outcome });
    expect(deliveredByHourDirection([o(17, 1, 'not_seen'), o(7, 0, 'seen'), o(17, 1, 'seen'), o(17, 0, 'seen'), o(7, 0, 'not_seen'), o(7, 0, 'unknown')])).toEqual([
      { hour: 7, directionId: 0, seen: 1, notSeen: 1 },
      { hour: 17, directionId: 0, seen: 1, notSeen: 0 },
      { hour: 17, directionId: 1, seen: 1, notSeen: 1 },
    ]);
  });
});
