import { describe, expect, it } from 'vitest';
import { trendWeekSplit } from '../routeMetrics';
import { mergeTrend, publishedTrend, type LiveTrendWeek } from '../liveDashboard';
import { LIVE_TREND_MAX_WEEKS } from '../rules/live';
import { weekMonday } from '../rules/days';

// CIV-6241 (Strategy): "The saved trend has one entry for each calendar week, Monday to Sunday. A week is added once it has ended, and an
// entry never overlaps another." Each morning's run reads 15 service dates.
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T12:00:00Z`) + i * 864e5).toISOString().slice(0, 10));
const good = (ds: string[]) => ds.map(date => ({ date, snapshots: 1000, healthy: true }));
const isWeekday = (d: string) => ![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
const late = (share: number): LiveTrendWeek['bands'] => ({ all: { late: { share, n: 100 }, bunching: null, extraWait: null, delivered: null } });
const entry = (dates: string[], share = 0.1): LiveTrendWeek => ({ dates, healthyDates: dates, bands: late(share) });
/** What one morning's run saves, from the first date it reads. */
const run = (first: string, n = 15, runs: (d: string) => boolean = () => true, share = 0.1): LiveTrendWeek[] => {
  const recorded = days(first, n), own = recorded.filter(runs);
  return trendWeekSplit(own, good(own), recorded).map(w => ({ week: w.week, ...(w.unproven && { unproven: w.unproven }), dates: w.dates, healthyDates: w.healthy, bands: late(share) }));
};
const weeks = (t: LiveTrendWeek[] | undefined) => t?.map(w => `${w.week} ${w.dates[0]} ${w.dates.length}`);

describe('CIV-6241: Live\'s saved trend has one entry per calendar week', () => {
  it('knows the Monday of any date', () => {
    expect(['2026-12-27', '2026-12-28', '2027-01-01', '2027-01-03'].map(weekMonday)).toEqual(['2026-12-21', '2026-12-28', '2026-12-28', '2026-12-28']);
  });
  it('adds only Monday-to-Sunday weeks wholly inside the days read, and always finds one in a daily run', () => {
    expect(weeks(run('2026-12-12'))).toEqual(['2026-12-14 2026-12-14 7']); // to Saturday the 26th: the week of the 21st hasn't ended
    for (const first of days('2026-12-01', 14)) expect(run(first).length).toBeGreaterThan(0);
    expect(run('2026-12-01', 53).map(w => w.week)).toEqual(['2027-01-11', '2027-01-04', '2026-12-28', '2026-12-21', '2026-12-14', '2026-12-07']);
  });
  it('adds nothing on a run a day later, and the week that just ended on the first run after a Sunday', () => {
    const saturday = mergeTrend(undefined, run('2026-12-11')); // to Friday the 25th
    expect(weeks(mergeTrend(saturday, run('2026-12-12')))).toEqual(weeks(saturday));
    expect(weeks(mergeTrend(saturday, run('2026-12-13')))).toEqual(['2026-12-21 2026-12-21 7', '2026-12-14 2026-12-14 7']);
  });
  it('doesn\'t save a week with a day nobody recorded, nor one that begins on the first, part-recorded day', () => {
    const recorded = days('2026-12-12', 17).filter(d => d !== '2026-12-16');
    expect(trendWeekSplit(recorded, good(recorded), recorded).map(w => w.week)).toEqual(['2026-12-21']);
    expect(run('2026-12-14', 14).map(w => w.week)).toEqual(['2026-12-21']);
  });
  it('doesn\'t save the week a route was first recorded in, though other routes were recorded all week (November 25)', () => {
    expect(weeks(mergeTrend(undefined, run('2026-11-22', 22, d => d >= '2026-11-25')))).toEqual(['2026-12-07 2026-12-07 7', '2026-11-30 2026-11-30 7']);
    expect(weeks(run('2026-11-22', 22))?.at(-1)).toBe('2026-11-23 2026-11-23 7'); // a route recorded from the start
  });
  it('saves a weekday-only route\'s week, a holiday it doesn\'t run included, and skips a week it never ran', () => {
    const weekdays = (d: string) => isWeekday(d) && d !== '2026-12-25';
    expect(weeks(run('2026-12-11', 18, weekdays))).toEqual(['2026-12-21 2026-12-21 4', '2026-12-14 2026-12-14 5']);
    // Daily runs from December 14 on: every week that has ended is saved by one of them.
    let saved: LiveTrendWeek[] | undefined;
    for (const first of days('2026-11-29', 30)) saved = mergeTrend(saved, run(first, 16, weekdays));
    expect(weeks(saved)).toEqual(['2027-01-04 2027-01-04 5', '2026-12-28 2026-12-28 5', '2026-12-21 2026-12-21 4', '2026-12-14 2026-12-14 5', '2026-12-07 2026-12-07 5']);
    expect(weeks(run('2026-12-13', 15, d => d < '2026-12-20'))).toEqual(['2026-12-14 2026-12-14 6']);
  });
  it('gives every week several mornings to be saved, so a missed run or two loses none, even where a run\'s days begin on its Monday', () => {
    // The runs that save the week of January 11, by the first date they hold; the last whole day is 15 later.
    const savedBy = (runs: (d: string) => boolean) => days('2026-12-28', 21).filter(first => run(first, 16, runs).some(w => w.week === '2027-01-11' && !w.unproven));
    expect(savedBy(() => true)).toEqual(days('2027-01-02', 9));
    expect(savedBy(isWeekday)).toEqual(days('2027-01-02', 7)); // needs the Friday before
  });
  it('keeps the whole calendar weeks already saved and drops the overlapping and two-day ones (504, December 28)', () => {
    const old = [days('2026-12-20', 7), days('2026-12-13', 7), days('2026-12-08', 7), days('2026-12-07', 7), days('2026-12-11', 2), days('2026-12-07', 2), days('2026-12-01', 7), days('2026-11-30', 7), days('2026-11-28', 2)].map(d => entry(d));
    expect(weeks(mergeTrend(old, undefined))).toEqual(['2026-12-07 2026-12-07 7', '2026-11-30 2026-11-30 7']);
    expect(weeks(mergeTrend(old, run('2026-12-14', 13)))).toEqual(['2026-12-07 2026-12-07 7', '2026-11-30 2026-11-30 7']);
    expect(weeks(mergeTrend([entry(days('2026-12-10', 2))], run('2026-12-12')))).toEqual(['2026-12-14 2026-12-14 7']); // only a short one saved
  });
  it('keeps a weekday-only route\'s saved weeks, and drops its short ones', () => {
    const old = [days('2026-12-14', 5), days('2026-12-07', 5), days('2026-12-03', 2)].map(d => entry(d));
    expect(mergeTrend(old, undefined)?.map(w => w.week)).toEqual(['2026-12-14', '2026-12-07']);
  });
  it('gives a week read again its new figures, even with fewer good days, so a re-read leaves no week on an older method', () => {
    const saved = mergeTrend(undefined, run('2026-12-13'))!;
    const again = run('2026-12-13', 15, () => true, 0.3).map(w => ({ ...w, healthyDates: w.healthyDates.slice(1) }));
    expect(mergeTrend(saved, again)!.map(w => w.bands.all?.late?.share)).toEqual([0.3, 0.3]);
  });
  it('saves the first week of a route back from a break, by the weeks saved before it, and not a part-recorded one (CIV-7855)', () => {
    // A school route: last ran December 18, back January 4; the run of January 11 holds no earlier date for it.
    const school = (d: string) => isWeekday(d) && (d <= '2026-12-18' || d >= '2027-01-04');
    const before = mergeTrend(undefined, run('2026-12-11', 16, school)), back = run('2026-12-26', 16, school);
    expect(back.map(w => [w.week, w.unproven])).toEqual([['2027-01-04', true]]);
    const saved = mergeTrend(before, back)!;
    expect(weeks(saved)).toEqual(['2027-01-04 2027-01-04 5', '2026-12-14 2026-12-14 5']);
    expect(saved.some(w => 'unproven' in w)).toBe(false);
    expect(mergeTrend(undefined, back)).toBeUndefined(); // nothing saved: it may be new to the recordings
    // The 56-day re-read: weeks saved after the one first recorded in don't vouch for it.
    const reread = run('2026-11-22', 57, d => d >= '2026-11-25');
    expect(mergeTrend([entry(days('2026-11-30', 7))], reread)?.at(-1)?.week).toBe('2026-11-30');
    // A week left out doesn't change which older entries count as whole, or the publish check would refuse the file.
    const andSaturday = run('2026-12-26', 16, d => d >= '2027-01-04' && d !== '2027-01-10');
    expect(weeks(mergeTrend([entry(days('2026-12-14', 5))], andSaturday))).toEqual(['2027-01-04 2027-01-04 6', '2026-12-14 2026-12-14 5']);
    // The same week again, as the run's days move on: its new figures.
    expect(mergeTrend(saved, run('2026-12-27', 16, school, 0.3))![0].bands.all?.late?.share).toBe(0.3);
  });
  it('keeps a week\'s figures when the week read again has no good day (CIV-7855)', () => {
    const saved = mergeTrend(undefined, run('2026-12-13'))!, empty = run('2026-12-13', 15, () => true, 0.3).map(w => ({ ...w, healthyDates: [] }));
    expect(mergeTrend(saved, empty)!.map(w => w.bands.all?.late?.share)).toEqual([0.1, 0.1]);
    expect(weeks(mergeTrend(undefined, empty))).toEqual(weeks(saved)); // the week still has its entry
  });
  it('keeps a year at most, and nothing when there is nothing', () => {
    const many = Array.from({ length: LIVE_TREND_MAX_WEEKS + 5 }, (_, i) => entry(days(days('2025-01-06', 7 * i + 1).at(-1)!, 7)));
    const kept = mergeTrend(many, undefined)!;
    expect(kept).toHaveLength(LIVE_TREND_MAX_WEEKS);
    expect(kept[0].week).toBe(many.at(-1)!.dates[0]);
    expect(mergeTrend(undefined, undefined)).toBeUndefined();
  });
  it('finds the weeks a route held by hand carries beside its reason', () => {
    const t = [entry(days('2026-12-07', 7))];
    expect(publishedTrend({ trend: t })).toBe(t);
    expect(publishedTrend({ v3: { trend: t } })).toBe(t);
    expect(publishedTrend({ v3: {} })).toBeUndefined();
  });
});
