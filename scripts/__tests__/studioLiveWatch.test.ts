import { describe, expect, it } from 'vitest';
import { lastServiceDay, serviceDayMinutes, staleAgencies, thinRecorderDays, watchFolders, watchNamesKey, watchReport, STUDIO_LIVE_STALE_DAYS, STUDIO_LIVE_WATCH_HISTORY_DAYS } from '../studioLiveWatch';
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
});
