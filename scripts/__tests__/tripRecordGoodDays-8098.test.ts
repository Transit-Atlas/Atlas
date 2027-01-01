/**
 * CIV-8098: one day that failed its timetable check stopped the agency's whole trip record, good days included. The days that
 * pass are now saved. A bad day never is, the run still fails for it, and it gets a private note that is opened once.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FeedCoverage } from '../live/live-gtfs-feeds';
import { dayMatch, failLastingMisses, windowStops, type WindowDayMatch } from '../live/live-gtfs-for-window';
import { build } from '../live/live-trip-record';
import { unsavedDays } from '../live/tripRecordFailure';
import { issueTitleUsed } from '../ops/oneIssue';
import { postEach } from '../ops/tell-private-note';
import { datesNotSaved, tripRecordKey, type ObsFile } from '../../shared/liveTripRecord';

const feed: FeedCoverage = { key: 'NOW', dir: '/x', version: 'NOW', start: '20261101', end: '20270131' };
const row = (date: string, problem: string | null, total = 100): WindowDayMatch => ({ date, feed: 'NOW', matched: problem ? 1 : total, total, share: 1, problem, others: [] });
const temp = (name: string) => mkdtempSync(join(tmpdir(), `trip-8098-${name}-`));

describe('whether the check stops the run', () => {
  const good = row('2026-11-24', null), bad = row('2026-11-25', 'below 90%');
  it('one bad day among good ones does not stop the trip record, and still stops a Live report', () => {
    expect(windowStops([good, bad], true)).toBe(false);
    expect(windowStops([good, bad], false)).toBe(true);
  });
  it('a wrong timetable for the whole window still stops it, beside a day with no positions or one left out by name too', () => {
    expect(windowStops([bad, { ...bad, date: '2026-11-26' }], true)).toBe(true);
    expect(windowStops([bad, row('2026-11-26', null, 0), { ...good, leftOut: 'CIV-8092' }], true)).toBe(true);
  });
});

describe('a route set aside must fit its timetable on a day that passes', () => {
  /** `n` trips on a route, `known` of them in the timetable. */
  const trips = (route: string, n: number, known: number) => Array.from({ length: n }, (_, i) => [`${route}-${i < known ? 'in' : 'out'}-${i}`, route] as const);
  const check = (days: (readonly (readonly [string, string])[])[][]) => {
    const on = new Map(days.map((d, i) => [`2026-11-2${i + 4}`, new Map(d.flat())] as const));
    const known = new Map([['NOW', new Set([...on.values()].flatMap(d => [...d.keys()].filter(id => id.includes('-in-'))))]]);
    return failLastingMisses([...on].map(([date, d]) => dayMatch(date, new Set(d.keys()), feed, known, 0.9, d)), on, known).map(r => r.problem);
  };
  const aside301 = [trips('301', 50, 0), trips('7', 150, 150), trips('9', 20, 20)];
  it('a bad day where the route fits is no proof', () => {
    expect(check([aside301, [trips('301', 50, 50), trips('7', 150, 0), trips('9', 150, 0)]])[0]).toMatch(/301 fits the timetable on no day/);
    expect(check([aside301, [trips('301', 50, 50), trips('7', 150, 150)]])).toEqual([null, null]);
  });
  it('a day failed for its own route is no proof for another day', () => {
    // Day 2 fits 301 but sets 9 aside, which fits only on day 1: each was the other's proof. Day 3 fits neither, and sets 5 aside, which fits nowhere.
    const day1 = [trips('301', 50, 0), trips('7', 150, 150), trips('9', 20, 20)];
    const day2 = [trips('301', 50, 50), trips('7', 150, 150), trips('5', 50, 0)];
    const [first, second] = check([day1, day2]);
    expect(second).toMatch(/5 fits the timetable on no day/);
    expect(first).toMatch(/301 fits the timetable on no day/);
  });
});

describe('the files built', () => {
  const DAYS = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26'];
  const built = async (dates: string[], bad: string[]) => {
    const dir = temp('build'); mkdirSync(join(dir, 'out'));
    const obs: ObsFile = { schema: 2, agency: 'grt', route: '7', runs: dates.map((date, i) => ({ date, directionId: 0, tripId: 't', vehicleId: 'v', stops: [{ stopId: 's', t: 1000 + i, delaySec: 5 }] })), unmatched: [] };
    writeFileSync(join(dir, 'out', 'grt-7-obs.json'), JSON.stringify(obs));
    const notSaved = datesNotSaved({ days: DAYS.map(date => ({ date, problem: bad.includes(date) ? 'below 90%' : null })) });
    await build('grt', join(dir, 'out'), join(dir, 'to'), '2026-11-26', null, undefined, undefined, notSaved);
    return new Map(DAYS.filter(d => existsSync(join(dir, 'to', tripRecordKey('grt', d)))).map(d => [d, readFileSync(join(dir, 'to', tripRecordKey('grt', d))).toString('base64')]));
  };
  it.each([['in the middle', '2026-11-24'], ['the newest', '2026-11-26']])('a bad day %s is not saved, and the good days are the same files without it', async (_, bad) => {
    const all = await built(DAYS, []), some = await built(DAYS, [bad]);
    expect([...some.keys()]).toEqual(DAYS.filter(d => d !== bad));
    for (const [d, file] of some) expect(file, d).toBe(all.get(d));
  });
});

it("a bus still out after midnight on a bad night isn't saved under the next day", async () => {
  const root = temp('night'), gtfs = join(root, 'gtfs'), archive = join(root, 'archive'), out = join(root, 'out');
  for (const d of [gtfs, archive, out]) mkdirSync(d);
  const lon = (m: number) => -63.6 + m / 80_500, STOPS = [0, 1000, 2000, 3000];
  const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  const put = (file: string, rows: string[]) => writeFileSync(join(gtfs, `${file}.txt`), rows.join('\n') + '\n');
  const trips = { evening: 20 * 60, late: 24 * 60 + 45, day: 9 * 60 };
  put('routes', ['route_id,route_short_name,route_long_name,route_type', '7,7,Seven,3']);
  put('stops', ['stop_id,stop_name,stop_lat,stop_lon', ...STOPS.map((m, i) => `s${i},Stop ${i},44.65,${lon(m)}`)]);
  put('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...STOPS.map((m, i) => `sh,44.65,${lon(m)},${i}`)]);
  put('calendar_dates', ['service_id,date,exception_type', 'all,20261129,1', 'all,20261130,1']);
  put('feed_info', ['feed_publisher_name,feed_version', 'X,one']);
  put('trips', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', ...Object.keys(trips).map(t => `7,all,${t},Downtown,0,sh`)]);
  put('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...Object.entries(trips).flatMap(([t, start]) => STOPS.map((_, i) => `${t},${clock(start + 2 * i)},${clock(start + 2 * i)},s${i},${i}`))]);
  // Monday, November 30, local clock (UTC-4). "late" is Sunday night's 12:45 AM bus; "extra" is in no timetable.
  const lines = new Map<string, string[]>();
  for (const [bus, trip, startMin] of [['b0', 'evening', -4 * 60], ['b1', 'late', 45], ['b2', 'extra', 60], ['b3', 'day', 9 * 60]] as const) {
    for (let i = 0; i <= 6; i++) {
      const ts = Date.parse('2026-11-30T04:00:00Z') / 1000 + startMin * 60 + i * 60, day = new Date(ts * 1000).toISOString().slice(0, 10);
      (lines.get(day) ?? lines.set(day, []).get(day)!).push(JSON.stringify({ ts, v: [[bus, trip, 44.65, lon(i * 500), ts]] }));
    }
  }
  for (const [day, l] of lines) writeFileSync(join(archive, `7-${day}.jsonl`), l.join('\n'));
  execFileSync('npx', ['tsx', 'scripts/live/live-segment-delay.ts', '--agency', 'halifax', '--gtfs', gtfs, '--archive', archive, '--route', '7', '--out', join(root, 'x.json'), '--days', '3', '--obs-out', join(out, 'halifax-7-obs.json')], { stdio: 'pipe' });
  const saved = async (to: string, notSaved: Set<string>) => {
    await build('halifax', out, join(root, to), '2026-11-30', null, undefined, undefined, notSaved);
    const dir = join(root, to, tripRecordKey('halifax', 'x'), '..');
    const { gunzipSync } = await import('node:zlib');
    return Object.fromEntries(readdirSync(dir).sort().map(f => { const d = JSON.parse(gunzipSync(readFileSync(join(dir, f))).toString()); return [d.date, [...d.trips, ...d.unmatched].map((t: { tripId: string }) => t.tripId).sort()]; }));
  };
  expect(await saved('all', new Set())).toEqual({ '2026-11-29': ['evening', 'extra', 'late'], '2026-11-30': ['day'] });
  expect(await saved('some', datesNotSaved({ days: [{ date: '2026-11-29', problem: 'below 90%' }, { date: '2026-11-30', problem: null }] }))).toEqual({ '2026-11-30': ['day'] });
}, 60_000);

describe('the script', () => {
  /** Runs live-trip-record.sh with every step stubbed; the timetable step leaves `days` in its report. Returns its exit code and the steps it ran. */
  const run = (days: WindowDayMatch[], env: Record<string, string> = {}) => {
    const dir = temp('sh'), log = join(dir, 'calls.txt');
    mkdirSync(join(dir, 'scripts/live'), { recursive: true });
    copyFileSync('scripts/live/live-trip-record.sh', join(dir, 'scripts/live/live-trip-record.sh'));
    writeFileSync(join(dir, 'scripts/live/live-analyze.sh'), `echo analyse >> ${log}\n`);
    writeFileSync(join(dir, 'match.json'), JSON.stringify({ days }));
    writeFileSync(join(dir, 'npx'), `#!/bin/bash\necho "$2 $3" >> ${log}\ncase "$2" in *for-window*) cp ${dir}/match.json "$LIVE_DATA/review/timetable-match.json";; *trip-record.ts) [ "$3" = build ] && : > "$LIVE_DATA/review/set-aside-notes.txt";; esac\nexit 0\n`);
    chmodSync(join(dir, 'npx'), 0o755);
    const r = spawnSync('bash', [join(dir, 'scripts/live/live-trip-record.sh'), 'grt'], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, LIVE_DATA: join(dir, 'data'), LABEL: 'agency 1/1', ...env } });
    const calls = readFileSync(log, 'utf8');
    return { code: r.status, out: r.stdout, uploaded: calls.includes('live-trip-record.ts upload'), told: calls.includes('tripRecordFailure.ts') };
  };
  const good = row('2026-11-24', null), bad = row('2026-11-25', 'below 90%');
  it('saves the good days and still fails, and the public log names no day', () => {
    const r = run([good, bad]);
    expect(r).toMatchObject({ code: 1, uploaded: true, told: true });
    expect(r.out).not.toMatch(/2026-|grt/);
    expect(run([good])).toMatchObject({ code: 0, uploaded: true, told: false });
  });
  it('a replacement of saved days stops at a bad day', () => {
    expect(run([good, bad], { TRIP_RECORD_AGAIN: '1' })).toMatchObject({ code: 1, uploaded: false });
  });
});

describe('the private note for a day not saved', () => {
  const [note] = unsavedDays('grt', [row('2026-11-24', null), row('2026-11-25', 'below 90%')]);
  const post = async (usedTitles: string[]) => {
    const sent: { title: string; body: string }[] = [];
    const opened = await postEach('T', [note], 'https://x/1', async t => usedTitles.includes(t), async (_, body) => { sent.push(body as { title: string; body: string }); });
    return { opened, sent };
  };
  it('says to look for the timetable first, and by when', () => {
    expect(note).toMatch(/^grt 2026-11-25: 1 of 100 trips .* Look for the day's timetable, then record the day or list it .* around 2027-01-24$/);
  });
  it('is opened once for a day, and not again after someone closed it', async () => {
    const first = await post([]);
    expect(first.opened).toBe(1);
    expect(first.sent[0].title).toBe('T: grt 2026-11-25');
    expect((await post(['T: grt 2026-11-25'])).opened).toBe(0);
  });
  it('looks through closed issues too, on every page', async () => {
    const asked: string[] = [], page = (titles: string[]) => new Response(JSON.stringify(titles.map(title => ({ title }))));
    const read = async (path: string) => { asked.push(path); return path.includes('&page=2') ? page(['T: grt 2026-11-25']) : page(Array.from({ length: 100 }, (_, i) => `other ${i}`)); };
    expect(await issueTitleUsed('T: grt 2026-11-25', '2026-11-25', read)).toBe(true);
    expect(asked.every(p => p.includes('state=all'))).toBe(true);
    expect(await issueTitleUsed('T: grt 2026-11-26', '2026-11-26', read)).toBe(false);
  });
});

it('the workflow posts those notes one by one, from the file the script fills', () => {
  const workflow = readFileSync('.github/workflows/live-trip-record.yml', 'utf8');
  expect(workflow).toContain('NOTES_FILE: ${{ env.TRIP_RECORD_UNSAVED }}');
  expect(workflow).toMatch(/tell-private-note\.ts "[^"]+" --each/);
});
