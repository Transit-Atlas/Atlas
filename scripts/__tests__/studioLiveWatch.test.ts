import { describe, expect, it } from 'vitest';
import { healthKey, healthRows, matchRateCollapsed, matchSharesOf, type HealthRow, lastServiceDay, serviceDayMinutes, staleAgencies, thinRecorderDays, watchFolders, watchNamesKey, watchReport, STUDIO_LIVE_STALE_DAYS, STUDIO_LIVE_WATCH_HISTORY_DAYS } from '../studioLiveWatch';
import type { StudioLivePointer } from '../studioLiveRun';

const NOW = new Date('2026-12-04T10:00:00Z');
const entry = (builtAt: string) => ({ run: '1', builtAt, files: [], thisWeekGoodDays: 7, lastWeekGoodDays: 7 });

describe('CIV-3866 Studio Live watch', () => {
  it('flags a build STUDIO_LIVE_STALE_DAYS or more days old, only among the agencies given', () => {
    expect(STUDIO_LIVE_STALE_DAYS).toBe(2);
    const pointer: StudioLivePointer = { generatedAt: NOW.toISOString(), agencies: {
      fresh: entry('2026-12-04T09:50:00Z'),
      yesterday: entry('2026-12-03T09:50:00Z'),
      stuck: entry('2026-11-30T23:39:00Z'),
      paused: entry('2026-11-01T00:00:00Z'),
    } };
    expect(staleAgencies(pointer, ['fresh', 'yesterday', 'stuck', 'new'], NOW)).toEqual(['stuck']);
    expect(staleAgencies(null, ['fresh'], NOW)).toEqual([]);
  });

  it('judges the last full service day against the usual day by minutes covered; a missing day is thin, a brand-new recorder is not judged', () => {
    const last = lastServiceDay(NOW, 'America/Toronto', 4);
    expect(last).toBe('2026-12-03');
    const dates = Array.from({ length: STUDIO_LIVE_WATCH_HISTORY_DAYS + 1 }, (_, i) => new Date(Date.parse('2026-11-19T12:00:00Z') + i * 86_400_000).toISOString().slice(0, 10));
    expect(dates.at(-1)).toBe(last);
    const full = (overrides: Record<string, number>) => new Map(dates.map(d => [d, overrides[d] ?? 1440]));
    const minutes = new Map<string, Map<string, number>>([
      ['ok', full({})],
      ['holed', full({ [last]: 1000 })],
      ['silent', new Map([...full({})].filter(([d]) => d !== last))],
      ['new', new Map([[last, 300]])],
    ]);
    expect(thinRecorderDays(minutes, () => last)).toEqual(['holed', 'silent']);
  });

  // CIV-5064: the watch rates the service day Live's analysis rates (local time, to the service-day end), not a UTC day.
  it('takes each agency\'s last full service day: west of Toronto at 09:47 UTC the day before is still under way', () => {
    const run = new Date('2026-12-11T09:47:00Z');
    expect(lastServiceDay(run, 'America/Halifax', 4)).toBe('2026-12-10');
    expect(lastServiceDay(run, 'America/Toronto', 4)).toBe('2026-12-10');
    expect(lastServiceDay(run, 'America/Los_Angeles', 4)).toBe('2026-12-09');
    const folders = watchFolders('2026-12-10');
    expect(folders[0]).toBe('2026-11-25');
    expect(folders.at(-1)).toBe('2026-12-11');
  });

  it('counts an evening gap on the service day it falls in, so one gap gives one thin day (Halifax, Dec 10)', () => {
    const tz = 'America/Halifax', last = '2026-12-10';
    // A recorder once a minute from 04:00 AST on 2026-11-26 to 04:00 AST on 2026-12-11 (08:00 UTC), except 19:15 AST
    // Dec 10 to 00:30 AST Dec 11 (23:15 to 04:30 UTC), as the Halifax feed was.
    const start = Date.parse('2026-11-26T08:00:00Z') / 1000, end = Date.parse('2026-12-11T08:00:00Z') / 1000;
    const gapFrom = Date.parse('2026-12-10T23:15:00Z') / 1000, gapTo = Date.parse('2026-12-11T04:30:00Z') / 1000;
    const keys: string[] = [];
    for (let t = start; t < end; t += 60) if (t < gapFrom || t >= gapTo) keys.push(`v2/halifax/${new Date(t * 1000).toISOString().slice(0, 10)}/${t}.json`);
    const byServiceDay = serviceDayMinutes(keys, tz, 4, last);
    expect(byServiceDay.size).toBe(STUDIO_LIVE_WATCH_HISTORY_DAYS + 1);
    expect(byServiceDay.get('2026-12-09')).toBe(1440);
    expect(byServiceDay.get(last)).toBe(1440 - 315);
    expect(thinRecorderDays(new Map([['halifax', byServiceDay]]), () => last)).toEqual(['halifax']);
    // By UTC day the same gap splits: 45 min on Dec 10 (passes the good-day share) and 270 min on Dec 11.
    const byUtc = new Map<string, number>();
    for (const k of keys) { const d = k.split('/')[2]; byUtc.set(d, (byUtc.get(d) ?? 0) + 1); }
    expect(byUtc.get('2026-12-10')).toBe(1440 - 45);
  });

  it('reports counts only, and all clear when nothing is wrong', () => {
    const bad = watchReport({ stale: 1, recording: 12, thin: 0, recorders: 9, day: '2026-12-03' });
    expect(bad.problem).toBe(true);
    expect(bad.body).toContain('1 of 12');
    const ok = watchReport({ stale: 0, recording: 12, thin: 0, recorders: 9, day: '2026-12-03' });
    expect(ok.problem).toBe(false);
    expect(ok.body).toContain('All clear.');
  });

  it('names the private key that lists the agencies, never an agency (CIV-5064)', () => {
    const key = watchNamesKey('2026-12-11');
    expect(key).toBe('studio-live/watch/2026-12-11.json');
    const r = watchReport({ stale: 0, recording: 11, thin: 1, recorders: 11, day: '2026-12-10', namesKey: key });
    expect(r.body).toContain(key);
    expect(r.body).toContain('1 of 11');
    expect(r.body).not.toMatch(/halifax|yrt|spokane/i);
  });

  // CIV-6490: the issue is in the private Atlas-Internal repo, so it names each agency behind a count (#1554 needed a trace).
  it('names each agency behind the counts in the issue body when given its names', () => {
    const r = watchReport({ stale: 1, neverBuilt: 1, recording: 11, thin: 2, collapsed: 1, recorders: 9, day: '2026-12-10', namesKey: 'studio-live/watch/2026-12-11.json', names: {
      stale: [{ slug: 'yrt', builtAt: '2026-12-08T09:50:00Z' }], neverBuilt: ['grt'],
      thin: [{ slug: 'spokane', serviceDay: '2026-12-10', minutes: 401 }], listFailed: ['halifax'], collapsed: [{ slug: 'ttc', serviceDay: '2026-12-10' }],
    } });
    expect(r.body).toContain('- yrt: build 2+ days old (built 2026-12-08)');
    expect(r.body).toContain('- grt: failed to build, and never built before');
    expect(r.body).toContain('- spokane: thin recorder day 2026-12-10 (401 minutes recorded)');
    expect(r.body).toContain('- halifax: recordings not readable');
    expect(r.body).toContain('- ttc: trip-match rate fell under half its 7-day level on 2026-12-10');
    expect(r.body).toContain('Details are in studio-live/watch/2026-12-11.json');
    const clear = watchReport({ stale: 0, recording: 11, thin: 0, recorders: 9, day: '2026-12-10', names: { stale: [], neverBuilt: [], thin: [], collapsed: [], listFailed: [] } });
    expect(clear.body).toContain('All clear.');
  });

  // CIV-5463
  it('builds one health row per service day: minutes (0 when none) and the match share (null when unknown), oldest first', () => {
    const rows = healthRows(new Map([['2026-12-10', 1400], ['2026-12-08', 900]]), new Map([['2026-12-10', 0.97], ['2026-12-09', 0.95]]), '2026-12-10');
    expect(rows).toHaveLength(STUDIO_LIVE_WATCH_HISTORY_DAYS);
    expect(rows.at(-1)).toEqual({ date: '2026-12-10', minutes: 1400, matchShare: 0.97 });
    expect(rows.at(-2)).toEqual({ date: '2026-12-09', minutes: 0, matchShare: 0.95 });
    expect(rows.at(-3)).toEqual({ date: '2026-12-08', minutes: 900, matchShare: null });
    expect(rows[0].date).toBe('2026-11-27');
    expect(healthKey('x')).toBe('studio-live/health/x.json');
  });

  it('reads the match shares out of a live-gtfs-for-window report', () => {
    const shares = matchSharesOf({ days: [{ date: '2026-12-09', share: 0.9 }, { date: '2026-12-10', share: null }, { date: '2026-12-11' }] });
    expect([...shares]).toEqual([['2026-12-09', 0.9]]);
    expect(matchSharesOf(null).size).toBe(0);
  });

  const series = (last: string, shares: (number | null)[]): HealthRow[] =>
    shares.map((matchShare, i) => ({ date: new Date(Date.parse(`${last}T12:00:00Z`) - (shares.length - 1 - i) * 86_400_000).toISOString().slice(0, 10), minutes: 1440, matchShare }));

  it('flags a feed whose last day is under half its 7-day median, and only that one', () => {
    const rows = new Map<string, HealthRow[]>([
      ['halved', series('2026-12-10', [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.44])],
      ['exactlyHalf', series('2026-12-10', [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.45])],
      ['steady', series('2026-12-10', [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9])],
    ]);
    expect(matchRateCollapsed(rows, () => '2026-12-10')).toEqual(['halved']);
  });

  it('does not judge a feed with fewer than 4 baseline days with a share, or none on its last day', () => {
    const rows = new Map<string, HealthRow[]>([
      ['few', series('2026-12-10', [null, null, null, null, 0.9, 0.9, 0.9, 0.1])],
      ['four', series('2026-12-10', [null, null, null, 0.9, 0.9, 0.9, 0.9, 0.1])],
      ['noLast', series('2026-12-10', [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, null])],
    ]);
    expect(matchRateCollapsed(rows, () => '2026-12-10')).toEqual(['four']);
  });

  it('puts the collapsed count in the report, makes it a problem, and names no feed', () => {
    const r = watchReport({ stale: 0, recording: 11, thin: 0, collapsed: 2, recorders: 9, day: '2026-12-10', namesKey: 'studio-live/watch/2026-12-11.json' });
    expect(r.problem).toBe(true);
    expect(r.body).toContain('fell under half their 7-day level: 2 of 9');
    expect(watchReport({ stale: 0, recording: 11, thin: 0, recorders: 9, day: '2026-12-10' }).problem).toBe(false);
    // CIV-6311: GRT never built, so it was never stale, and failed for days unseen.
    const never = watchReport({ stale: 0, neverBuilt: 1, recording: 12, thin: 0, recorders: 11, day: '2026-12-16' });
    expect(never.problem).toBe(true);
    expect(never.body).toContain('never built before: 1.');
  });
});
