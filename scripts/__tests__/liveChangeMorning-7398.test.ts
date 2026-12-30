import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAX_STOP_DELAY_SEC } from '../../shared/stopDelay.js';

// CIV-7398: the morning a timetable changes (Sunday, November 29 to Monday, November 30, 2026), every way a trip number can be used in the old
// timetable, in the new one, and by a bus. The right trip for each comes from Strategy's rule (`right` below), written out apart from the code.
// The days on either side, and one timetable loaded alone, don't change timetable: there a number is its one trip, on the date its start is nearest.
const lon = (m: number) => -63.6 + m / 79_300;
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
const LIMIT = MAX_STOP_DELAY_SEC / 60, DAY = 24 * 60, SIX = 6 * 60;

/** How a timetable uses the two numbers A and B: not at all, one whole trip, one run in two pieces, or a bus not in service, with or without times in the file. */
type Kind = 'none' | 'A' | 'B' | 'A+B' | 'A not in service' | 'A not in service, no times';
/** Minutes after midnight of the timetable's own service day (Sunday for the old one, Monday for the new). */
interface Use { kind: Kind; start: number; long: number }
const KINDS: Kind[] = ['A', 'B', 'A+B', 'A not in service'];
const uses = (times: [number, number][]): Use[] => [{ kind: 'none', start: 0, long: 0 }, ...KINDS.flatMap(kind => times.map(([start, long]) => ({ kind, start, long })))];
const OLD = uses([[4 * 60, 8], [22 * 60, 8], [28 * 60, 150], [29 * 60 + 20, 8], [29 * 60 + 56, 8], [30 * 60 + 10, 20]]);
const NEW = uses([[20, 8], [5 * 60, 120], [5 * 60 + 20, 8], [5 * 60 + 56, 8], [6 * 60 + 40, 8], [14 * 60, 8]]);
/** When the bus first reports, and the number it gives early and late in its run. */
const SEEN = [3 * 60 + 50, 5 * 60 + 22, 5 * 60 + 57, 6 * 60 + 2, 6 * 60 + 45, 7 * 60 + 4, 7 * 60 + 5, 7 * 60 + 31, 9 * 60, 14 * 60 + 2, 22 * 60 + 3, 23 * 60 + 57];
const GIVES = [['A', 'A'], ['B', 'B'], ['A', 'B']];
const one = (start: number | null): Use => (start == null ? { kind: 'none', start: 0, long: 0 } : { kind: 'A', start, long: 8 });
const UNTIMED: Use = { kind: 'A not in service, no times', start: 0, long: 0 };
/** One number, by its start in each timetable, and when the bus is seen: cases answered by hand below. */
const BY_HAND: [number | null, number | null, number][] = [[5 * 60 + 30, null, 5 * 60 + 30], [null, 22 * 60, 30], [4 * 60, 22 * 60, 5 * 60], [5 * 60 + 30, 5 * 60 + 45, 5 * 60 + 40], [29 * 60 + 56, 6 * 60 + 40, 6 * 60 + 22]];
const cases = [...OLD.flatMap(old => NEW.flatMap(next => SEEN.flatMap(seen => GIVES.map(gives => ({ old, next, seen, gives }))))), ...BY_HAND.map(([old, next, seen]) => ({ old: one(old), next: one(next), seen, gives: ['A', 'A'] })),
  ...[2 * 60, 2 * 60 + 29, 2 * 60 + 30, 2 * 60 + 45].flatMap(seen => [{ old: one(27 * 60 + 30), next: UNTIMED, seen, gives: ['A', 'A'] }, { old: UNTIMED, next: one(3 * 60 + 30), seen, gives: ['A', 'A'] }]),
  ...[7 * 60, 9 * 60 - 1, 9 * 60, 11 * 60 + 8, 11 * 60 + 9].map(seen => ({ old: UNTIMED, next: one(10 * 60), seen, gives: ['A', 'A'] }))];

/** A number's trip in one timetable, in minutes of Monday's clock. */
function trip(u: Use, number: string, shift: number) {
  if (u.kind === 'none' || !(u.kind === 'A+B' || u.kind[0] === number)) return null;
  return { feed: shift ? 'old' : 'new', from: u.start - shift, to: u.start + u.long - shift };
}
const away = (t: number, x: { from: number; to: number }, days = 0) => Math.max(0, x.from + days * DAY - t, t - x.to - days * DAY);
/** Strategy's rule for one report, as `<timetable>`, or `none`. */
function right(c: { old: Use; next: Use }, number: string, t: number): string {
  let night = trip(c.old, number, DAY), today = trip(c.next, number, 0);
  // Out of service with no times: the passenger trip of the other day only within an hour of its times, before 6 AM and after.
  if (c.old.kind === UNTIMED.kind) return today && away(t, today) <= LIMIT ? 'new' : 'old';
  if (c.next.kind === UNTIMED.kind) return night && away(t, night) <= LIMIT ? 'old' : 'new';
  if (night && t >= SIX && t > night.to + LIMIT) night = null; // timed to end over an hour ago
  if (night && away(t, night, 1) < away(t, night)) night = null; // nearer on Monday, which the old timetable doesn't cover
  if (today && away(t, today, -1) < away(t, today)) today = null;
  if (!night || !today) return (night ?? today)?.feed ?? 'none';
  const [n, d] = [away(t, night), away(t, today)];
  if (n !== d) return n < d ? 'old' : 'new';
  if (n > 0) return 'old'; // a tie, with neither running
  return Math.abs(t - night.from) <= Math.abs(t - today.from) ? 'old' : 'new';
}
const DAYS = ['2026-11-29', '2026-11-30', '2026-12-01'], SUNDAY = 0, MONDAY = 1;
type Case = (typeof cases)[number];
/** The timetables loaded. */
type Load = 'both' | 'old' | 'new';
const dateOf = (day: number) => ['2026-11-28', ...DAYS, '2026-12-02'][day + 1];
/** The service date by the clock alone: before 6 AM is still the night before. */
const clockDate = (day: number, t: number) => dateOf(t < SIX ? day - 1 : day);
/** A number's timetable and service date on a day whose timetable is the day before's too: main's rule since #1858. */
function plain(u: Use, feed: string, number: string, day: number, t: number): [string, string] {
  if (!trip(u, number, 0)) return ['none', clockDate(day, t)];
  if (u.kind.startsWith('A not')) return [feed, clockDate(day, t)];
  return [feed, Math.abs(t - u.start) <= Math.abs(t + DAY - u.start) ? dateOf(day) : dateOf(day - 1)];
}
/** The trips the bus's reports go to, in order, each with its date: one run while its number is a piece of the trip it is already on. */
function expected(c: Case, id: string, on = MONDAY, load: Load = 'both'): string[] {
  const [first, second] = c.gives, use = (feed: string) => (feed === 'old' ? c.old : c.next);
  const decide = (number: string, at: number): [string, string] => {
    // A bus that changes number just after midnight is already on the next day.
    const day = on + Math.floor(at / DAY), t = at % DAY;
    if (load !== 'both' || day !== MONDAY) { const feed = load !== 'both' ? load : day === SUNDAY ? 'old' : 'new'; return plain(use(feed), feed, number, day, t); }
    const feed = right(c, number, t);
    return [feed, feed === 'old' ? DAYS[SUNDAY] : feed === 'new' ? DAYS[MONDAY] : clockDate(day, t)];
  };
  const name = ([feed, date]: [string, string], number: string) => `${feed} ${id}${feed !== 'none' && use(feed).kind === 'A+B' ? 'A' : number} ${date}`;
  const a = decide(first, c.seen);
  if (second === first || (a[0] !== 'none' && use(a[0]).kind === 'A+B')) return [name(a, first)];
  return [name(a, first), name(decide(second, c.seen + 4), second)];
}

const argv = process.argv;
const LOADS: Load[] = ['both', 'old', 'new'];
/** With one timetable loaded, only the cases where the other has no such number: it isn't there to matter. */
const inLoad = (c: Case, load: Load) => load === 'both' || (load === 'old' ? c.next : c.old).kind === 'none';
/** Runs' trips worked out with both timetables loaded, and the analysis run with last night's trips put on the new day. */
let runTrips: typeof import('../live/segment-delay/runTrips.js').tripsOfRuns, misdated: Promise<unknown>;
const got = new Map<string, string[]>(), key = (load: Load, day: number, i: number) => `${load} b${i}.${day}`;
beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-7398g-'));
  const feed = (name: string, dates: string[], use: (c: (typeof cases)[number]) => Use) => {
    const dir = join(root, name); mkdirSync(dir);
    const put = (file: string, rows: string[]) => writeFileSync(join(dir, `${file}.txt`), rows.join('\n') + '\n');
    const trips = ['7,all,day,Downtown,0,whole,'], times: string[] = [];
    const stops = (id: string, at: number[], ids: number[], timed = true) => ids.forEach((s, i) => { const t = timed ? clock(at[i]) : ''; times.push(`${id},${t},${t},s${s},${i}`); });
    stops('day', [720, 724, 728], [0, 1, 2]);
    cases.forEach((c, i) => {
      const { kind, start, long } = use(c), ends = [start, start + long / 2, start + long];
      if (kind === 'none') return;
      if (kind !== 'A+B') { trips.push(`7,all,n${i}${kind[0]},${kind.startsWith('A not') ? 'Not In Service' : 'Downtown'},0,whole,`); stops(`n${i}${kind[0]}`, ends, [0, 1, 2], kind !== UNTIMED.kind); return; }
      trips.push(`7,all,n${i}A,Downtown,0,a,k${i}`, `7,all,n${i}B,Downtown,0,b,k${i}`);
      stops(`n${i}A`, ends, [0, 1]); stops(`n${i}B`, ends.slice(1), [1, 2]);
    });
    put('routes', ['route_id,route_short_name,route_long_name,route_type', '7,7,Seven,3']);
    put('stops', ['stop_id,stop_name,stop_lat,stop_lon', ...[0, 1, 2].map(i => `s${i},Stop ${i},44.65,${lon(i * 2000)}`)]);
    put('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...Object.entries({ whole: [0, 4040], a: [0, 2000], b: [2000, 4040] }).flatMap(([id, e]) => e.map((m, i) => `${id},44.65,${lon(m)},${i}`))]);
    put('calendar_dates', ['service_id,date,exception_type', ...dates.map(d => `all,${d},1`)]);
    put('feed_info', ['feed_publisher_name,feed_version', `X,${name}`]);
    put('trips', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id,block_id', ...trips]);
    put('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...times]);
    return dir;
  };
  const feeds = [feed('old', ['20261128', '20261129'], c => c.old), feed('new', ['20261130', '20261201', '20261202'], c => c.next)];
  for (const load of LOADS) {
    const archive = join(root, `archive-${load}`); mkdirSync(archive);
    const snaps = new Map<number, unknown[]>(), reports: { vehicle: string; raw: string; sample: { t: number; lat: number; lon: number } }[] = [];
    const at = (day: number, min: number, bus: string, number: string, metres: number) => {
      const t = Date.parse(`${DAYS[day]}T04:00:00Z`) / 1000 + min * 60;
      (snaps.get(t) ?? snaps.set(t, []).get(t)!).push([bus, number, 44.65, lon(metres), t]);
      reports.push({ vehicle: bus, raw: number, sample: { t, lat: 44.65, lon: lon(metres) } });
    };
    DAYS.forEach((_, day) => {
      for (let m = 0; m <= 8; m++) at(day, 720 + m, 'day', 'day', m * 500);
      cases.forEach((c, i) => { if (inLoad(c, load)) for (let m = 0; m <= 8; m += 2) at(day, c.seen + m, `b${i}.${day}`, `n${i}${c.gives[m < 4 ? 0 : 1]}`, m * 500); });
    });
    for (const day of [...DAYS, '2026-12-02']) {
      const from = Date.parse(`${day}T04:00:00Z`) / 1000;
      writeFileSync(join(archive, `7-${day}.jsonl`), [...snaps].filter(([t]) => t >= from && t < from + 86_400).sort(([a], [b]) => a - b).map(([ts, v]) => JSON.stringify({ ts, v })).join('\n'));
    }
    // The analysis reads its arguments as it loads, so each set of timetables loads it afresh.
    vi.resetModules();
    process.argv = [...argv.slice(0, 2), '--agency', 'halifax', '--gtfs', load === 'both' ? feeds.join(',') : feeds[load === 'old' ? 0 : 1], '--archive', archive, '--route', '7', '--out', join(root, 'x-segments.json'), '--days', '5'];
    const { vehicleRuns } = await import('../live/segment-delay/runs.js');
    const { tripsOfRuns } = await import('../live/segment-delay/runTrips.js');
    if (load === 'both') runTrips = tripsOfRuns;
    const { tripById, excludedTripIds, rawTripId_ } = await import('../live/segment-delay/gtfs.js');
    const { FEEDS } = await import('../live/segment-delay/setup.js');
    const named = new Map(FEEDS.map((f, i) => [f.key, load !== 'both' ? load : i ? 'new' : 'old']));
    const dates = new Map<string, string>(), { starts } = tripsOfRuns(reports);
    for (const { vehicle, sample } of reports) { const run = starts.get(sample); if (run) dates.set(`${vehicle} ${sample.t}`, run.date); }
    for (const [bus, l] of vehicleRuns) got.set(`${load} ${bus}`, l.sort((a, b) => a.first.t - b.first.t).map(r => {
      const cut = r.tripId.indexOf(':'), raw = r.tripId.slice(cut + 1), known = tripById.has(r.tripId) || excludedTripIds.has(r.tripId), date = dates.get(`${bus} ${r.first.t}`);
      return `${known ? `${cut < 0 ? load : named.get(r.tripId.slice(0, cut))} ${tripById.has(r.tripId) ? rawTripId_(r.tripId) : raw}` : `none ${raw}`} ${date}`;
    }));
  }
  vi.resetModules();
  vi.doMock('../live/segment-delay/runTrips.js', async original => {
    const real = await original<typeof import('../live/segment-delay/runTrips.js')>();
    return { ...real, tripsOfRuns: (r: Parameters<typeof real.tripsOfRuns>[0]) => { const x = real.tripsOfRuns(r); for (const t of x.trips) if (t.date === DAYS[SUNDAY]) t.date = DAYS[MONDAY]; return x; } };
  });
  process.argv = [...argv.slice(0, 2), '--agency', 'halifax', '--gtfs', feeds.join(','), '--archive', join(root, 'archive-both'), '--route', '7', '--out', join(root, 'x-segments.json'), '--days', '5'];
  misdated = import('../live/segment-delay/runs.js').then(() => 'finished', e => String(e));
  await misdated;
  vi.doUnmock('../live/segment-delay/runTrips.js');
}, 300_000);
afterAll(() => { process.argv = argv; });

describe('the trip a bus is on, the morning the timetable changes', () => {
  const check = (load: Load, day: number) => {
    const mine = cases.map((c, i) => ({ c, i })).filter(({ c }) => inLoad(c, load));
    const wrong = mine.flatMap(({ c, i }) => {
      const want = expected(c, `n${i}`, day, load), have = got.get(key(load, day, i)) ?? [];
      return want.join() === have.join() ? [] : [`old ${JSON.stringify(c.old)} new ${JSON.stringify(c.next)} seen ${clock(c.seen)} gives ${c.gives.join(' then ')}: ${have.join(', ')}; should be ${want.join(', ')}`];
    });
    expect({ cases: mine.length, wrong: wrong.length, first: wrong.slice(0, 12) }).toEqual({ cases: mine.length, wrong: 0, first: [] });
  };
  it('follows the rule for every use of its number', () => check('both', MONDAY));
  it.each<[string, Load, number]>([
    ["the old timetable's last day, with the new one loaded too", 'both', 0],
    ["the new timetable's second day, with the old one loaded too", 'both', 2],
    ["the timetable's last day, loaded alone", 'old', 0],
    ['the morning after its last day, loaded alone', 'old', 1],
    ['two days after its last day, loaded alone', 'old', 2],
    ['the day before its first day, loaded alone', 'new', 0],
    ["the timetable's first day, loaded alone", 'new', 1],
    ['an ordinary day, loaded alone', 'new', 2],
  ])('is its number\'s one trip on %s', (_, load, day) => check(load, day));
  // Named cases with the answer written by hand, so a mistake in `right` itself shows too. Times are Monday's clock; the old timetable's day is Sunday.
  it.each<[string, Kind, number, Kind, number, number, string[], string[]]>([
    ["is on no trip at 3:50 AM where only the old timetable has the number, at 4 AM", 'A', 4 * 60, 'none', 0, 3 * 60 + 50, ['A', 'A'], ['none A 2026-11-29']],
    ["is on last night's trip where both have the number at 5:20 AM", 'A', 29 * 60 + 20, 'A', 5 * 60 + 20, 5 * 60 + 22, ['A', 'A'], ['old A 2026-11-29']],
    ["stays on last night's split run when the hour passes partway along it", 'A+B', 29 * 60 + 56, 'none', 0, 7 * 60 + 4, ['A', 'B'], ['old A 2026-11-29']],
    ["is on last night's trip timed until 6:30 AM, not today's at 6:40, when first seen partway", 'A', 28 * 60, 'A', 6 * 60 + 40, 6 * 60 + 2, ['A', 'A'], ['old A 2026-11-29']],
    ["is out of service at 6:45 AM where last night's trip ended at 6:04 and today's bus not in service leaves at 6:40", 'A', 29 * 60 + 56, 'A not in service', 6 * 60 + 40, 6 * 60 + 45, ['A', 'A'], ['new A 2026-11-30']],
    ["is on no trip at 5:30 AM where only the old timetable has the number, at 5:30 AM", 'A', 5 * 60 + 30, 'none', 0, 5 * 60 + 30, ['A', 'A'], ['none A 2026-11-29']],
    ["is on no trip at 12:30 AM where only the new timetable has the number, at 10 PM", 'none', 0, 'A', 22 * 60, 30, ['A', 'A'], ['none A 2026-11-29']],
    ["is on no trip at 5 AM where the number is 4 AM in the old timetable and 10 PM in the new", 'A', 4 * 60, 'A', 22 * 60, 5 * 60, ['A', 'A'], ['none A 2026-11-29']],
    ["is on today's trip at 5:40 AM where the number is 5:30 AM in the old timetable and 5:45 in the new", 'A', 5 * 60 + 30, 'A', 5 * 60 + 45, 5 * 60 + 40, ['A', 'A'], ['new A 2026-11-30']],
    ["is on last night's trip at 6:22 AM, 18 minutes after its end and 18 before today's starts", 'A', 29 * 60 + 56, 'A', 6 * 60 + 40, 6 * 60 + 22, ['A', 'A'], ['old A 2026-11-29']],
    ["is left out at 2 AM where last night's passenger trip is at 3:30 AM and today's bus not in service has no times", 'A', 27 * 60 + 30, UNTIMED.kind, 0, 2 * 60, ['A', 'A'], ['new A 2026-11-30']],
    ["is on last night's passenger trip at 2:45 AM where today's bus not in service has no times", 'A', 27 * 60 + 30, UNTIMED.kind, 0, 2 * 60 + 45, ['A', 'A'], ['old A 2026-11-29']],
    ["is left out at 2 AM where today's passenger trip is at 3:30 AM and last night's bus not in service has no times", UNTIMED.kind, 0, 'A', 3 * 60 + 30, 2 * 60, ['A', 'A'], ['old A 2026-11-29']],
    ["is on today's passenger trip at 2:45 AM where last night's bus not in service has no times", UNTIMED.kind, 0, 'A', 3 * 60 + 30, 2 * 60 + 45, ['A', 'A'], ['new A 2026-11-30']],
    ["is left out at 7 AM where today's passenger trip is at 10 AM and last night's bus not in service has no times", UNTIMED.kind, 0, 'A', 10 * 60, 7 * 60, ['A', 'A'], ['old A 2026-11-29']],
    ["is on that 10 AM trip from 9 AM, an hour before it", UNTIMED.kind, 0, 'A', 10 * 60, 9 * 60, ['A', 'A'], ['new A 2026-11-30']],
    ["is left out a minute before 9 AM", UNTIMED.kind, 0, 'A', 10 * 60, 9 * 60 - 1, ['A', 'A'], ['old A 2026-11-29']],
    ["is on last night's 3:30 AM trip from exactly an hour before it where today's bus not in service has no times", 'A', 27 * 60 + 30, UNTIMED.kind, 0, 2 * 60 + 30, ['A', 'A'], ['old A 2026-11-29']],
    ["is on no trip once last night's ended over an hour ago", 'A', 29 * 60 + 56, 'none', 0, 7 * 60 + 5, ['A', 'A'], ['none A 2026-11-30']],
  ])('%s', (_, oldKind, oldStart, newKind, newStart, seen, gives, want) => {
    const i = cases.findIndex(c => c.old.kind === oldKind && c.old.start === oldStart && c.next.kind === newKind && c.next.start === newStart && c.seen === seen && c.gives.join() === gives.join());
    expect(got.get(key('both', MONDAY, i))?.map(x => x.replace(`n${i}`, ''))).toEqual(want);
  });
  it('is one run through a silence of exactly 10 minutes, and a new one after a second more', () => {
    // Last night's trip ends at 6:04 AM, so a run that starts by 7:04 is on it and one that starts later is on none.
    const i = cases.findIndex(c => c.old.kind === 'A' && c.old.start === 29 * 60 + 56 && c.next.kind === 'none'), from = Date.parse(`${DAYS[MONDAY]}T11:00:00Z`) / 1000;
    const run = (gap: number) => runTrips([0, gap].map(sec => ({ vehicle: 'x', raw: `n${i}A`, sample: { t: from + sec, lat: 44.65, lon: lon(0) } }))).trips.map(t => t.date);
    expect(run(600)).toEqual([DAYS[SUNDAY], DAYS[SUNDAY]]);
    expect(run(601)).toEqual([DAYS[SUNDAY], DAYS[MONDAY]]);
  });
  it('stops the analysis where a trip is measured on another day\'s timetable', async () => {
    expect(await misdated).toContain("Measured on another day's timetable (CIV-7398): 2026-11-30");
  });
  it('covers buses on each timetable and on neither, whole and in pieces', () => {
    const kinds = new Set(cases.flatMap(c => expected(c, '').map((x, _i, l) => x.split(' ')[0] + (l.length > 1 ? ' two runs' : ''))));
    expect([...kinds].sort()).toEqual(['new', 'new two runs', 'none', 'none two runs', 'old', 'old two runs']);
  });
});
