/**
 * CIV-7602: one route running service that is in no timetable (a light rail's Christmas trains) stopped its agency's whole trip
 * record, good days included. That route is set aside and named in the day's file; a wrong timetable must still stop the day.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FeedCoverage } from '../live/live-gtfs-feeds';
import { dayMatch, failLastingMisses, serviceDateTripRoutes, setRoutesAside } from '../live/live-gtfs-for-window';
import { build } from '../live/live-trip-record';
import { tripRecordFailure } from '../live/tripRecordFailure';
import { torontoServiceStart } from '../live/live-fetch-archive';
import { ALARM_MARKER } from '../ops/oneIssue';
import { noteBody, noteLines, postNote } from '../ops/tell-private-note';
import { failedInBody, quietFailuresBody, withReasons } from '../ops/tell-quiet-failures';
import { buildTripRecords, setAsideByDate, setAsideWithoutTrips, type ObsFile } from '../../shared/liveTripRecord';

const feed: FeedCoverage = { key: 'NOW', dir: '/x', version: 'NOW', start: '20261201', end: '20270131' };
/** `n` trips on a route, `known` of them in the timetable. */
const trips = (route: string, n: number, known: number) => Array.from({ length: n }, (_, i) => [`${route}-${i < known ? 'in' : 'out'}-${i}`, route] as const);
const day = (...routes: (readonly (readonly [string, string])[])[]) => new Map(routes.flat());
const inTimetable = (live: ReadonlyMap<string, string>) => new Set([...live.keys()].filter(id => id.includes('-in-')));
const match = (live: Map<string, string>, others: [string, Set<string>][] = [], on = true) =>
  dayMatch('2026-12-25', new Set(live.keys()), feed, new Map([['NOW', inTimetable(live)], ...others]), 0.9, on ? live : undefined);

describe('a day whose misses are on one route', () => {
  const christmas = day(trips('301', 52, 0), trips('7', 80, 80), trips('201', 60, 60));

  it('passes with that route set aside and named, its trips still counted in the share', () => {
    expect(match(christmas)).toMatchObject({ matched: 140, total: 192, problem: null, routesSetAside: [{ route: '301', matched: 0, total: 52 }] });
  });
  it('still fails without the switch, as the reports read it', () => {
    const off = match(christmas, [], false);
    expect(off.problem).toMatch(/below 90%/);
    expect(off).not.toHaveProperty('routesSetAside');
  });
  it('sets nothing aside on a day that passes anyway', () => {
    expect(match(day(trips('301', 5, 0), trips('7', 95, 95)))).not.toHaveProperty('routesSetAside');
  });
});

describe('a day that must still fail', () => {
  it('a wrong timetable: hardly any route matches', () => {
    expect(match(day(trips('301', 52, 0), trips('7', 80, 1), trips('201', 60, 2))).problem).toMatch(/below 90%/);
  });
  it('the routes set aside carry half of the trips or more', () => {
    expect(match(day(trips('301', 50, 0), trips('7', 50, 50))).problem).toMatch(/below 90%/);
    expect(match(day(trips('301', 49, 0), trips('7', 51, 51))).problem).toBeNull();
  });
  it('the other routes together are below the share', () => {
    expect(match(day(trips('301', 20, 0), trips('7', 80, 71))).problem).toMatch(/below 90%/);
    expect(match(day(trips('301', 20, 0), trips('7', 80, 72))).problem).toBeNull();
  });
  it('another timetable matches more of the day', () => {
    const live = day(trips('301', 52, 0), trips('7', 80, 80), trips('201', 60, 60));
    expect(match(live, [['OLD', new Set(live.keys())]]).problem).toMatch(/OLD matches more/);
  });
  it('a route with half of its trips in the timetable is not set aside', () => {
    const live = day(trips('301', 40, 20), trips('7', 60, 60));
    expect(setRoutesAside(live, inTimetable(live), 0.9)).toBeNull();
  });
});

it("reads each trip's route from the archive file's name, dashes included", () => {
  const start = torontoServiceStart('2026-12-25');
  const files: Record<string, string> = {
    '301-A-2026-12-25.jsonl': JSON.stringify({ ts: start + 60, v: [['car', 't1']] }),
    '7-2026-12-26.jsonl': JSON.stringify({ ts: start + 72000, v: [['car', 't2']] }),
  };
  expect([...serviceDateTripRoutes(Object.keys(files), f => files[f], '2026-12-25')]).toEqual([['t1', '301-A'], ['t2', '7']]);
});

it("the day's file keeps the trips and names the route; other days' files don't change", () => {
  const unmatched = ['2026-12-24', '2026-12-25', '2026-12-26'].map(date => ({ date, tripId: 'a', vehicleId: 'v', firstT: 1, lastT: 2 }));
  const obs: ObsFile[] = [{ schema: 2, agency: 'x', route: '301', runs: [], unmatched }];
  const out = buildTripRecords(obs, undefined, undefined, new Map([['2026-12-24', []], ['2026-12-25', ['301']]]));
  expect(out.get('2026-12-25')).toMatchObject({ routesSetAside: ['301'], unmatched: [{ route: '301', tripId: 'a' }] });
  expect(out.get('2026-12-24')).toEqual(buildTripRecords(obs).get('2026-12-24'));
  expect(out.get('2026-12-24')).not.toHaveProperty('routesSetAside');
});

it('a day whose set-aside trips are missing is caught before it is saved', () => {
  const run = (date: string, route: string) => ({ schema: 2 as const, agency: 'x', route, runs: [], unmatched: [{ date, tripId: 'a', vehicleId: 'v', firstT: 1, lastT: 2 }] });
  const aside = setAsideByDate({ days: [{ date: '2026-12-24' }, { date: '2026-12-25', routesSetAside: [{ route: '301', matched: 0, total: 52 }] }] });
  expect([...aside]).toEqual([['2026-12-25', [{ route: '301', matched: 0, total: 52 }]]]);
  const names = new Map([...aside].map(([date, routes]) => [date, routes.map(r => r.route)]));
  const lost = buildTripRecords([run('2026-12-25', '7'), run('2026-12-26', '7')], undefined, undefined, names).get('2026-12-25')!;
  expect(setAsideWithoutTrips(lost)).toEqual(['301']);
  const kept = buildTripRecords([run('2026-12-25', '301'), run('2026-12-26', '7')], undefined, undefined, names).get('2026-12-25')!;
  expect(setAsideWithoutTrips(kept)).toEqual([]);
});

describe('a route that fits its timetable on no day', () => {
  const holiday = day(trips('301', 52, 0), trips('7', 140, 140)), normal = day(trips('301', 60, 60), trips('7', 150, 150));
  const rows = (days: Map<string, string>[]) => {
    const on = new Map(days.map((d, i) => [`2026-12-2${i + 4}`, d] as const)), known = new Set(days.flatMap(d => [...inTimetable(d)]));
    return failLastingMisses([...on].map(([date, d]) => dayMatch(date, new Set(d.keys()), feed, new Map([['NOW', known]]), 0.9, d)), on, new Map([['NOW', known]]));
  };
  it('passes the one odd day beside a normal one', () => {
    const [a, b] = rows([normal, holiday]);
    expect(a.problem).toBeNull();
    expect(b).toMatchObject({ problem: null, routesSetAside: [{ route: '301' }] });
  });
  it('a holiday that is the only day read fails, and passes on the next run, beside an ordinary day', () => {
    expect(rows([holiday])[0].problem).toMatch(/fits the timetable on no day/);
    expect(rows([holiday, normal]).map(r => r.problem)).toEqual([null, null]);
  });
  it('fails every day when a second timetable never joined', () => {
    for (const r of rows([holiday, holiday])) { expect(r.problem).toMatch(/301 fits the timetable on no day/); expect(r).not.toHaveProperty('routesSetAside'); }
  });
});

describe('a day built with a route set aside', () => {
  const aside = new Map([['2026-11-25', [{ route: '301', matched: 1, total: 52 }]]]);
  const analysed = (route: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'trip-aside-'));
    mkdirSync(join(dir, 'out'));
    const unmatched = ['2026-11-25', '2026-11-26'].map(date => ({ date, tripId: 'a', vehicleId: 'v', firstT: 1, lastT: 2 }));
    writeFileSync(join(dir, 'out', `grt-${route}-obs.json`), JSON.stringify({ schema: 2, agency: 'grt', route, runs: [], unmatched }));
    return dir;
  };
  const run = (dir: string, saved: boolean) => build('grt', join(dir, 'out'), join(dir, 'trips-out'), undefined, { exists: async () => saved }, undefined, aside);
  it('is noted once, when it is built: not on a later run that finds it saved', async () => {
    const dir = analysed('301');
    expect((await run(dir, false)).notes).toEqual(['grt, 2026-11-25: route 301 51 of its 52 trips are not in the timetable, and were saved without lateness']);
    expect(await run(dir, true)).toMatchObject({ made: 0, notes: [] });
  });
  it('builds nothing while the trips are missing, and the same day on the next run that has them', async () => {
    await expect(run(analysed('7'), false)).rejects.toThrow(/no day built/);
    expect(await run(analysed('301'), false)).toMatchObject({ made: 1 });
  });
});

describe('the private note', () => {
  const calls = async (open: number | null) => {
    const sent: { path: string; body: string }[] = [];
    await postNote('T', ['x, 2026-12-25: route 1'], 'https://x/1', {
      find: async () => (open === null ? null : { number: open, body: '' }),
      send: async (path, body) => { sent.push({ path, body: JSON.stringify(body) }); },
    });
    return sent;
  };
  it('opens one issue, or adds to the one still open, and marks it as written by a job, not a bug to explain', async () => {
    expect((await calls(null)).map(c => c.path)).toEqual(['/issues']);
    expect((await calls(7)).map(c => c.path)).toEqual(['/issues/7/comments']);
    expect(noteBody(['a'], 'u')).toMatch(ALARM_MARKER);
  });
  it('reads one note a line and none from an empty file', () => {
    expect(noteLines('a\n\n b \na\n')).toEqual(['a', 'b']);
    expect(noteLines('')).toEqual([]);
  });
});

describe('why an agency failed', () => {
  const bad = { date: '2026-12-25', feed: 'NOW', matched: 10, total: 192, share: 0.05, problem: 'below 90%', others: [] };
  it('the reason names the agency and the day; the public count names neither', () => {
    const { reason, count } = tripRecordFailure('someagency', 'timetable', [bad, { ...bad, date: '2026-12-24', problem: null }], 'x');
    expect(reason).toBe('someagency, timetable: 2026-12-25 10 of 192 trips in the timetable (below 90%)');
    expect(count).toBe("1 of 2 days can't be checked against a timetable");
  });
  it('another step gives its own last line, privately', () => {
    expect(tripRecordFailure('someagency', 'build', [bad], 'one\nno day built\n\n')).toEqual({ reason: 'someagency, build: no day built', count: null });
  });
  it('the script prints no name and writes the reason to the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trip-reason-'));
    writeFileSync(join(dir, 'timetable-match.json'), JSON.stringify({ days: [bad] }));
    const run = spawnSync('npx', ['tsx', 'scripts/live/tripRecordFailure.ts', '--slug', 'someagency', '--step', 'timetable', '--review', dir, '--label', 'agency 9/10'], { encoding: 'utf8', env: { ...process.env, TRIP_RECORD_REASONS: join(dir, 'reasons.txt') } });
    expect(run.stdout.trim()).toBe("agency 9/10: 1 of 1 days can't be checked against a timetable");
    expect(run.stderr).not.toContain('someagency');
    expect(readFileSync(join(dir, 'reasons.txt'), 'utf8')).toMatch(/^someagency, timetable: 2026-12-25/);
  });
  it('the private issue lists the reasons, so a new reason updates it; none are listed once every step passes', () => {
    const listed = withReasons(['Record the trips'], 'x, timetable: a | b -->\n\nx, timetable: a | b -->\ny, build: c\n');
    expect(listed).toEqual(['Record the trips', 'x, timetable: a b', 'y, build: c']);
    expect(failedInBody(quietFailuresBody('w', listed, 'https://x/1'))).toEqual([...listed].sort());
    expect(withReasons([], 'x, timetable: a')).toEqual([]);
  });

  // CIV-7846: a browser ends a comment at --!> as well as at -->.
  it.each(['-->', '--!>', '--|>'])('keeps the hidden line whole when a reason holds %s', end => {
    const listed = withReasons(['Record the trips'], `x, timetable: a ${end} b\ny, build: c`);
    expect(listed).toHaveLength(3);
    expect(listed.join('')).not.toContain('>');
    expect(failedInBody(quietFailuresBody('w', listed, 'url'))).toEqual([...listed].sort());
  });
});

it("only the trip record's own job sets routes aside, and never for the TTC, whose record comes from its report", () => {
  const script = readFileSync('scripts/live/live-trip-record.sh', 'utf8');
  expect(script.split('\n').filter(l => l.includes('--set-routes-aside 1'))).toEqual([expect.stringContaining('--agency "$AGENCY"')]);
  expect(script).toContain('--match "$REVIEW/timetable-match.json"');
  // The analysis keeps the set-aside trips only when it is told of them (a day with no rated run is outside its window).
  expect(script).toMatch(/LIVE_SET_ASIDE_REPORT="\$REVIEW\/timetable-match\.json" LIVE_TRIP_RECORD=1 .*step analyse/);
  for (const f of ['.github/workflows/live-report-refresh.yml', 'scripts/studio/studio-report.sh', 'scripts/live/liveArchiveAnalysis.ts', 'scripts/live/liveTtcAnalysis.ts']) {
    expect(readFileSync(f, 'utf8'), f).not.toContain('set-routes-aside');
  }
});
