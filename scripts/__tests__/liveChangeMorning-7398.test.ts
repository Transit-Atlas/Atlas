import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_STOP_DELAY_SEC } from '../../shared/stopDelay.js';

// CIV-7398: the morning a timetable changes (Sunday, November 29 to Monday, November 30, 2026), every way a trip number can be used in the old
// timetable, in the new one, and by a bus. The right trip for each comes from Strategy's rule (`right` below), written out apart from the code.
const lon = (m: number) => -63.6 + m / 79_300;
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
const LIMIT = MAX_STOP_DELAY_SEC / 60, DAY = 24 * 60, SIX = 6 * 60;

/** How a timetable uses the two numbers A and B: not at all, one whole trip, one run in two pieces, or a bus not in service. */
type Kind = 'none' | 'A' | 'B' | 'A+B' | 'A not in service';
/** Minutes after midnight of the timetable's own service day (Sunday for the old one, Monday for the new). */
interface Use { kind: Kind; start: number; long: number }
const KINDS: Kind[] = ['A', 'B', 'A+B', 'A not in service'];
const uses = (times: [number, number][]): Use[] => [{ kind: 'none', start: 0, long: 0 }, ...KINDS.flatMap(kind => times.map(([start, long]) => ({ kind, start, long })))];
const OLD = uses([[4 * 60, 8], [22 * 60, 8], [28 * 60, 150], [29 * 60 + 20, 8], [29 * 60 + 56, 8], [30 * 60 + 10, 20]]);
const NEW = uses([[20, 8], [5 * 60, 120], [5 * 60 + 20, 8], [5 * 60 + 56, 8], [6 * 60 + 40, 8], [14 * 60, 8]]);
/** When the bus first reports on Monday, and the number it gives early and late in its run. */
const SEEN = [3 * 60 + 50, 5 * 60 + 22, 5 * 60 + 57, 6 * 60 + 2, 6 * 60 + 45, 7 * 60 + 4, 7 * 60 + 5, 7 * 60 + 31, 9 * 60, 14 * 60 + 2];
const GIVES = [['A', 'A'], ['B', 'B'], ['A', 'B']];
const cases = OLD.flatMap(old => NEW.flatMap(next => SEEN.flatMap(seen => GIVES.map(gives => ({ old, next, seen, gives })))));

/** A number's trip in one timetable, in minutes of Monday's clock. */
function trip(u: Use, number: string, shift: number) {
  if (u.kind === 'none' || !(u.kind === 'A+B' || u.kind[0] === number)) return null;
  return { feed: shift ? 'old' : 'new', from: u.start - shift, to: u.start + u.long - shift };
}
const away = (t: number, x: { from: number; to: number }, days = 0) => Math.max(0, x.from + days * DAY - t, t - x.to - days * DAY);
/** Strategy's rule for one report, as `<timetable>`, or `none`. */
function right(c: { old: Use; next: Use }, number: string, t: number): string {
  let night = trip(c.old, number, DAY), today = trip(c.next, number, 0);
  if (night && t >= SIX && t > night.to + LIMIT) night = null; // timed to end over an hour ago
  if (night && away(t, night, 1) < away(t, night)) night = null; // nearer on Monday, which the old timetable doesn't cover
  if (today && away(t, today, -1) < away(t, today)) today = null;
  if (!night || !today) return (night ?? today)?.feed ?? 'none';
  const [n, d] = [away(t, night), away(t, today)];
  if (n !== d) return n < d ? 'old' : 'new';
  return Math.abs(t - night.from) <= Math.abs(t - today.from) ? 'old' : 'new';
}
/** The trips the bus's reports go to, in order: one run while its number is a piece of the trip it is already on. */
function expected(c: (typeof cases)[number], id: string): string[] {
  const [first, second] = c.gives, name = (feed: string, number: string) => {
    if (feed === 'none') return `none ${id}${number}`;
    const u = feed === 'old' ? c.old : c.next;
    return `${feed} ${id}${u.kind === 'A+B' ? 'A' : number}`;
  };
  const a = right(c, first, c.seen);
  if (second === first) return [name(a, first)];
  if (a !== 'none' && (a === 'old' ? c.old : c.next).kind === 'A+B') return [name(a, first)];
  return [name(a, first), name(right(c, second, c.seen + 4), second)];
}

const argv = process.argv;
let got: Map<string, string[]>;
beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-7398g-'));
  const feed = (name: string, dates: string[], use: (c: (typeof cases)[number]) => Use) => {
    const dir = join(root, name); mkdirSync(dir);
    const put = (file: string, rows: string[]) => writeFileSync(join(dir, `${file}.txt`), rows.join('\n') + '\n');
    const trips = ['7,all,day,Downtown,0,whole,'], times: string[] = [];
    const stops = (id: string, at: number[], ids: number[]) => ids.forEach((s, i) => times.push(`${id},${clock(at[i])},${clock(at[i])},s${s},${i}`));
    stops('day', [720, 724, 728], [0, 1, 2]);
    cases.forEach((c, i) => {
      const { kind, start, long } = use(c), ends = [start, start + long / 2, start + long];
      if (kind === 'none') return;
      if (kind !== 'A+B') { trips.push(`7,all,n${i}${kind[0]},${kind.endsWith('service') ? 'Not In Service' : 'Downtown'},0,whole,`); stops(`n${i}${kind[0]}`, ends, [0, 1, 2]); return; }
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
  const feeds = [feed('old', ['20261128', '20261129'], c => c.old), feed('new', ['20261130', '20261201'], c => c.next)];
  const archive = join(root, 'archive'); mkdirSync(archive);
  const snaps = new Map<number, unknown[]>(), at = (day: string, min: number, v: [string, string, number]) => {
    const t = Date.parse(`${day}T04:00:00Z`) / 1000 + min * 60;
    (snaps.get(t) ?? snaps.set(t, []).get(t)!).push([v[0], v[1], 44.65, lon(v[2]), t]);
  };
  for (const day of ['2026-11-29', '2026-11-30']) for (let m = 0; m <= 8; m++) at(day, 720 + m, ['day', 'day', m * 500]);
  cases.forEach((c, i) => { for (let m = 0; m <= 8; m += 2) at('2026-11-30', c.seen + m, [`b${i}`, `n${i}${c.gives[m < 4 ? 0 : 1]}`, m * 500]); });
  for (const day of ['2026-11-29', '2026-11-30']) {
    const from = Date.parse(`${day}T04:00:00Z`) / 1000;
    writeFileSync(join(archive, `7-${day}.jsonl`), [...snaps].filter(([t]) => t >= from && t < from + 86_400).sort(([a], [b]) => a - b).map(([ts, v]) => JSON.stringify({ ts, v })).join('\n'));
  }
  process.argv = [...argv.slice(0, 2), '--agency', 'halifax', '--gtfs', feeds.join(','), '--archive', archive, '--route', '7', '--out', join(root, 'x-segments.json'), '--days', '3'];
  const { vehicleRuns } = await import('../live/segment-delay/runs.js');
  const { tripById, excludedTripIds, rawTripId_ } = await import('../live/segment-delay/gtfs.js');
  const { FEEDS } = await import('../live/segment-delay/setup.js');
  const named = new Map(FEEDS.map((f, i) => [f.key, i ? 'new' : 'old']));
  got = new Map([...vehicleRuns].map(([bus, l]) => [bus, l.sort((a, b) => a.first.t - b.first.t).map(r => {
    const cut = r.tripId.indexOf(':'), raw = r.tripId.slice(cut + 1);
    return tripById.has(r.tripId) || excludedTripIds.has(r.tripId) ? `${named.get(r.tripId.slice(0, cut))} ${tripById.has(r.tripId) ? rawTripId_(r.tripId) : raw}` : `none ${raw}`;
  })]));
}, 300_000);
afterAll(() => { process.argv = argv; });

describe('the trip a bus is on, the morning the timetable changes', () => {
  it('follows the rule for every use of its number', () => {
    const wrong = cases.flatMap((c, i) => {
      const want = expected(c, `n${i}`), have = got.get(`b${i}`) ?? [];
      return want.join() === have.join() ? [] : [`old ${JSON.stringify(c.old)} new ${JSON.stringify(c.next)} seen ${clock(c.seen)} gives ${c.gives.join(' then ')}: ${have.join(', ')}; should be ${want.join(', ')}`];
    });
    expect({ cases: cases.length, wrong: wrong.length, first: wrong.slice(0, 12) }).toEqual({ cases: cases.length, wrong: 0, first: [] });
  });
  // Named cases with the answer written by hand, so a mistake in `right` itself shows too. Times are Monday's clock; the old timetable's day is Sunday.
  it.each<[string, Kind, number, Kind, number, number, string[], string[]]>([
    ["is on no trip at 3:50 AM where only the old timetable has the number, at 4 AM", 'A', 4 * 60, 'none', 0, 3 * 60 + 50, ['A', 'A'], ['none A']],
    ["is on last night's trip where both have the number at 5:20 AM", 'A', 29 * 60 + 20, 'A', 5 * 60 + 20, 5 * 60 + 22, ['A', 'A'], ['old A']],
    ["stays on last night's split run when the hour passes partway along it", 'A+B', 29 * 60 + 56, 'none', 0, 7 * 60 + 4, ['A', 'B'], ['old A']],
    ["is on last night's trip timed until 6:30 AM, not today's at 6:40, when first seen partway", 'A', 28 * 60, 'A', 6 * 60 + 40, 6 * 60 + 2, ['A', 'A'], ['old A']],
    ["is out of service at 6:45 AM where last night's trip ended at 6:04 and today's bus not in service leaves at 6:40", 'A', 29 * 60 + 56, 'A not in service', 6 * 60 + 40, 6 * 60 + 45, ['A', 'A'], ['new A']],
    ["is on no trip once last night's ended over an hour ago", 'A', 29 * 60 + 56, 'none', 0, 7 * 60 + 5, ['A', 'A'], ['none A']],
  ])('%s', (_, oldKind, oldStart, newKind, newStart, seen, gives, want) => {
    const i = cases.findIndex(c => c.old.kind === oldKind && c.old.start === oldStart && c.next.kind === newKind && c.next.start === newStart && c.seen === seen && c.gives.join() === gives.join());
    expect(got.get(`b${i}`)?.map(x => x.replace(`n${i}`, ''))).toEqual(want);
  });
  it('covers buses on each timetable and on neither, whole and in pieces', () => {
    const kinds = new Set(cases.flatMap((c, i) => expected(c, '').map(x => x.split(' ')[0] + (i >= 0 && expected(c, '').length > 1 ? ' two runs' : ''))));
    expect([...kinds].sort()).toEqual(['new', 'new two runs', 'none', 'none two runs', 'old', 'old two runs']);
  });
});
