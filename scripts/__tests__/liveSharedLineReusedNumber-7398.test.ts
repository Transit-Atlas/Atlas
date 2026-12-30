import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-7398, around a timetable change (Sunday, November 29 to Monday, November 30, 2026): a day reads the same with both timetables loaded as with
// its own alone, where two trips on one line stop at different places, and where a split run's number means something else in the other timetable.
const ROOT = join(import.meta.dirname, '..', '..');
const lon = (m: number) => -63.6 + m / 79_300;
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;

/** Stop `s<n>` is n km along the line; each trip passes a stop every 2 minutes. */
interface Trip { id: string; start: number; stops: number[]; shape: string; block?: string; sign?: string }
function feed(root: string, name: string, dates: string[], shapes: Record<string, [number, number]>, trips: Trip[]): string {
  const dir = join(root, name); mkdirSync(dir);
  const put = (file: string, rows: string[]) => writeFileSync(join(dir, `${file}.txt`), rows.join('\n') + '\n');
  put('routes', ['route_id,route_short_name,route_long_name,route_type', '7,7,Seven,3']);
  put('stops', ['stop_id,stop_name,stop_lat,stop_lon', ...[0, 1, 2, 3, 4].map(i => `s${i},Stop ${i},44.65,${lon(i * 1000)}`)]);
  put('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...Object.entries(shapes).flatMap(([id, ends]) => ends.map((m, i) => `${id},44.65,${lon(m)},${i}`))]);
  put('calendar_dates', ['service_id,date,exception_type', ...dates.map(d => `all,${d},1`)]);
  put('feed_info', ['feed_publisher_name,feed_version', `X,${name}`]);
  put('trips', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id,block_id', ...trips.map(t => `7,all,${t.id},${t.sign ?? 'Downtown'},0,${t.shape},${t.block ?? ''}`)]);
  put('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...trips.flatMap(t => t.stops.map((s, i) => `${t.id},${clock(t.start + 2 * i)},${clock(t.start + 2 * i)},s${s},${i}`))]);
  return dir;
}

/** A bus drives the whole line from `startMin` on `day`, on the number `trip` gives for each of its 17 reports. */
function drive(archive: Map<string, { ts: number; v: unknown[] }[]>, bus: string, day: string, startMin: number, trip: (i: number) => string) {
  const base = Date.parse(`${day}T04:00:00Z`) / 1000 + startMin * 60;
  for (let i = 0; i < 17; i++) (archive.get(day) ?? archive.set(day, []).get(day)!).push({ ts: base + i * 30, v: [[bus, trip(i), 44.65, lon(Math.min(i * 252, 4030)), base + i * 30]] });
}

/** The last analysis's runs on a timetable trip, of all its runs: a run too far from its trip's times is matched but not written out. */
let matched: string | undefined;
function analyse(root: string, name: string, feeds: string[], archive: Map<string, { ts: number; v: unknown[] }[]>) {
  const dir = join(root, `${name}-archive`), obs = join(root, `${name}.json`); mkdirSync(dir);
  for (const [day, l] of archive) writeFileSync(join(dir, `7-${day}.jsonl`), l.sort((a, b) => a.ts - b.ts).map(x => JSON.stringify(x)).join('\n'));
  const log = execFileSync('npx', ['tsx', 'scripts/live/live-segment-delay.ts', '--agency', 'halifax', '--gtfs', feeds.join(','), '--archive', dir, '--route', '7', '--out', join(root, `${name}-out.json`), '--days', '3', '--obs-out', obs], { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' });
  const got = JSON.parse(readFileSync(obs, 'utf8')) as { runs: { date: string; tripId: string; vehicleId: string; stops: unknown[] }[]; unmatched: { tripId: string; vehicleId: string }[] };
  matched = /runs matched (\d+\/\d+)/.exec(log)?.[1];
  return { runs: got.runs.map(r => `${r.date} ${r.vehicleId} ${r.tripId.replace(/^.*:/, '')} ${r.stops.length} stops`).sort(), unmatched: got.unmatched.map(r => `${r.vehicleId} ${r.tripId}`) };
}
const OLD = ['20261128', '20261129'], NEW = ['20261130', '20261201'];

describe('two trips on one line that stop at different places', () => {
  it('measures the day the same with both timetables, whichever bus reports first', () => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398s-'));
    const trips: Trip[] = [{ id: 'full', start: 11 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' }, { id: 'short', start: 10 * 60, stops: [0, 1, 2], shape: 'sh' }];
    const old = feed(root, 'old', OLD, { sh: [0, 4040] }, trips), next = feed(root, 'new', NEW, { sh: [0, 4040] }, trips);
    const archive = new Map<string, { ts: number; v: unknown[] }[]>();
    for (const day of ['2026-11-29', '2026-11-30']) { drive(archive, 'b1', day, 10 * 60, () => 'short'); drive(archive, 'b2', day, 11 * 60, () => 'full'); }
    const sunday = (r: { runs: string[] }) => r.runs.filter(x => x.startsWith('2026-11-29'));
    const alone = sunday(analyse(root, 'alone', [old], archive)), both = sunday(analyse(root, 'both', [old, next], archive));
    expect(alone).toContain('2026-11-29 b2 full 5 stops');
    expect(both).toEqual(alone);
  }, 60_000);
});

describe("a split run before 6 AM on a new timetable's first morning", () => {
  const PIECES: Record<string, [number, number]> = { a: [0, 2000], b: [2000, 4040], sh: [0, 4040] };
  const split = (first: string, start: number): Trip[] => [{ id: first, start, stops: [0, 1, 2], shape: 'a', block: 'k' }, { id: '2', start: start + 4, stops: [2, 3, 4], shape: 'b', block: 'k' }];
  it.each([
    ['another trip', [{ id: '2', start: 14 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' }] as Trip[]],
    ["another run's second piece", split('9', 14 * 60)],
  ])('stays one run where the old timetable uses its second number for %s', (_, oldTrips) => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398m-'));
    const old = feed(root, 'old', OLD, PIECES, oldTrips), next = feed(root, 'new', NEW, PIECES, [...split('1', 5 * 60 + 20), { id: 'day', start: 9 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' }]);
    const archive = new Map<string, { ts: number; v: unknown[] }[]>();
    drive(archive, 'b0', '2026-11-29', 14 * 60, i => (oldTrips.length > 1 && i < 8 ? '9' : '2'));
    drive(archive, 'b1', '2026-11-30', 5 * 60 + 20, i => (i < 8 ? '1' : '2'));
    drive(archive, 'b2', '2026-11-30', 9 * 60, () => 'day'); // a day whose recordings stop before 6 AM isn't written out
    expect(analyse(root, 'both', [old, next], archive)).toEqual({ runs: [`2026-11-29 b0 ${oldTrips[0].id} 5 stops`, '2026-11-30 b1 1 5 stops', '2026-11-30 b2 day 5 stops'], unmatched: [] });
  }, 60_000);
});

describe("the old timetable's last night run, still out after 6 AM on the new one's first morning", () => {
  const PIECES: Record<string, [number, number]> = { a: [0, 2000], b: [2000, 4040], sh: [0, 4040] };
  const owl = (start: number): Trip[] => [{ id: '1', start, stops: [0, 1, 2], shape: 'a', block: 'k' }, { id: '2', start: start + 4, stops: [2, 3, 4], shape: 'b', block: 'k' }];
  const day: Trip = { id: 'day', start: 9 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' };
  const other = (id: string): Trip => ({ id, start: 14 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' });
  it.each([
    ['crosses 6 AM and the new timetable has no such number', 29 * 60 + 56, []],
    ['crosses 6 AM and the new timetable uses its second number for a 2 PM trip', 29 * 60 + 56, [other('2')]],
    ['is first seen after 6 AM and the new timetable has no such number', 30 * 60 + 1, []],
    ['is first seen after 6 AM and the new timetable uses its number for a 2 PM trip', 30 * 60 + 1, [other('1')]],
  ])('stays one run of the night before where it %s', (_, start, reused) => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398o-'));
    const old = feed(root, 'old', OLD, PIECES, [...owl(start), day]), next = feed(root, 'new', NEW, PIECES, [day, ...reused]);
    const archive = new Map<string, { ts: number; v: unknown[] }[]>();
    drive(archive, 'b0', '2026-11-29', 9 * 60, () => 'day');
    drive(archive, 'b1', '2026-11-30', start - 24 * 60, i => (i < 8 ? '1' : '2'));
    drive(archive, 'b2', '2026-11-30', 9 * 60, () => 'day');
    for (const t of reused) drive(archive, 'b3', '2026-11-30', 14 * 60, () => t.id);
    const rest = ['2026-11-30 b2 day 5 stops', ...reused.map(t => `2026-11-30 b3 ${t.id} 5 stops`)];
    expect(analyse(root, 'both', [old, next], archive)).toEqual({ runs: ['2026-11-29 b0 day 5 stops', '2026-11-29 b1 1 5 stops', ...rest], unmatched: [] });
  }, 60_000);
});

describe("a number the day's timetable doesn't have, which the other one gives a split run's second piece", () => {
  it("isn't taken for that run's first piece, whose number the day's timetable gives another trip", () => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398u-'));
    const shapes: Record<string, [number, number]> = { a: [0, 2000], b: [2000, 4040], sh: [0, 4040] };
    const old = feed(root, 'old', OLD, shapes, [{ id: '1', start: 15 * 60, stops: [0, 1, 2], shape: 'a', block: 'k' }, { id: '2', start: 15 * 60 + 4, stops: [2, 3, 4], shape: 'b', block: 'k' }]);
    const next = feed(root, 'new', NEW, shapes, [{ id: '1', start: 14 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' }, { id: 'day', start: 9 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' }]);
    const archive = new Map<string, { ts: number; v: unknown[] }[]>();
    drive(archive, 'b0', '2026-11-29', 15 * 60, i => (i < 8 ? '1' : '2'));
    drive(archive, 'b1', '2026-11-30', 14 * 60, () => '2');
    drive(archive, 'b2', '2026-11-30', 9 * 60, () => 'day');
    expect(analyse(root, 'both', [old, next], archive)).toEqual({ runs: ['2026-11-29 b0 1 5 stops', '2026-11-30 b2 day 5 stops'], unmatched: ['b1 2'] });
  }, 60_000);
});

describe("a morning bus on the new timetable's first day, on a number the old one gives a 10 PM trip", () => {
  const LINE: Record<string, [number, number]> = { a: [0, 2000], b: [2000, 4040], sh: [0, 4040] };
  const whole = (id: string, start: number, sign?: string): Trip => ({ id, start, stops: [0, 1, 2, 3, 4], shape: 'sh', sign });
  const evening = [whole('77', 22 * 60)];
  const split: Trip[] = [{ id: '1', start: 22 * 60, stops: [0, 1, 2], shape: 'a', block: 'k' }, { id: '77', start: 22 * 60 + 4, stops: [2, 3, 4], shape: 'b', block: 'k' }];
  it.each([
    ['is left out where the new timetable has it as a bus not in service', evening, [whole('77', 9 * 60, 'Not In Service')], []],
    ["is on no trip where the new timetable doesn't have it", evening, [], ['b1 77']],
    ["is on no trip where the old one has it as a split run's second piece", split, [], ['b1 77']],
  ])('%s', (_, oldTrips, newTrips, unmatched) => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398e-'));
    const old = feed(root, 'old', OLD, LINE, [whole('day', 11 * 60), ...oldTrips]), next = feed(root, 'new', NEW, LINE, [whole('day', 11 * 60), ...newTrips]);
    const archive = new Map<string, { ts: number; v: unknown[] }[]>();
    drive(archive, 'b0', '2026-11-29', 11 * 60, () => 'day'); drive(archive, 'b1', '2026-11-30', 9 * 60, () => '77'); drive(archive, 'b2', '2026-11-30', 11 * 60, () => 'day');
    expect(analyse(root, 'both', [old, next], archive)).toEqual({ runs: ['2026-11-29 b0 day 5 stops', '2026-11-30 b2 day 5 stops'], unmatched });
    expect(matched).toBe('2/3');
  }, 60_000);
});

describe('a split overnight run more than an hour late, on a day the timetable does not change', () => {
  it('stays one run with both timetables loaded', () => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398l-'));
    const shapes: Record<string, [number, number]> = { a: [0, 2000], b: [2000, 4040], sh: [0, 4040] };
    const day: Trip = { id: 'day', start: 11 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' };
    const owl: Trip[] = [{ id: '1', start: 29 * 60, stops: [0, 1, 2], shape: 'a', block: 'k' }, { id: '2', start: 29 * 60 + 4, stops: [2, 3, 4], shape: 'b', block: 'k' }];
    const old = feed(root, 'old', OLD, shapes, [day]), next = feed(root, 'new', [...NEW, '20261202'], shapes, [day, ...owl]);
    const archive = new Map<string, { ts: number; v: unknown[] }[]>();
    for (const d of ['2026-11-29', '2026-11-30', '2026-12-01']) drive(archive, 'b0', d, 11 * 60, () => 'day');
    drive(archive, 'b1', '2026-12-01', 6 * 60 + 20, i => (i < 8 ? '1' : '2')); // Monday's 5 AM run, on Tuesday at 6:20
    expect(analyse(root, 'both', [old, next], archive).unmatched).toEqual([]);
    expect(matched).toBe('4/4');
  }, 60_000);
});

describe('one timetable loaded, the morning after its last day', () => {
  it("keeps last night's run more than an hour late on its trip", () => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398z-'));
    const old = feed(root, 'old', OLD, { sh: [0, 4040] }, [{ id: 'day', start: 11 * 60, stops: [0, 1, 2, 3, 4], shape: 'sh' }, { id: 'owl', start: 29 * 60 + 40, stops: [0, 1, 2, 3, 4], shape: 'sh' }]);
    const archive = new Map<string, { ts: number; v: unknown[] }[]>();
    drive(archive, 'b0', '2026-11-29', 11 * 60, () => 'day'); drive(archive, 'b1', '2026-11-30', 7 * 60 + 10, () => 'owl');
    expect(analyse(root, 'one', [old], archive).unmatched).toEqual([]);
    expect(matched).toBe('2/2');
  }, 60_000);
});
