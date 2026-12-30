import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// CIV-7398: three days on the old timetable and one on the next. The next one runs the short pattern most and moves a stop, but the window is
// mostly the old one's: its longer pattern stays the direction's main one, and the stop stays where the old one has it (TTC 118, December 2026).
const lon = (m: number) => -63.6 + m / 80_500;
const FULL = [0, 1000, 2000, 3000], SHORT = FULL.slice(0, 3);
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;

function feed(root: string, name: string, dates: string[], counts: { full: number; short: number }, movedM: number, late = false): string {
  const dir = join(root, name); mkdirSync(dir);
  const put = (file: string, rows: string[]) => writeFileSync(join(dir, `${file}.txt`), rows.join('\n') + '\n');
  const trips = (['full', 'short'] as const).flatMap(kind => Array.from({ length: counts[kind] }, (_, i) => ({ id: `${name}-${kind}-${i}`, kind, start: 8 * 60 + 20 * i + (kind === 'short' ? 10 : 0) })));
  if (late) trips.push({ id: 'late', kind: 'full', start: 24 * 60 + 20 });
  put('routes', ['route_id,route_short_name,route_long_name,route_type', '7,7,Seven,3']);
  put('stops', ['stop_id,stop_name,stop_lat,stop_lon', ...FULL.map((m, i) => `s${i},Stop ${i},44.65,${lon(m + (i === 1 ? movedM : 0))}`)]);
  put('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...FULL.map((m, i) => `full,44.65,${lon(m)},${i}`), ...SHORT.map((m, i) => `short,44.65,${lon(m)},${i}`)]);
  put('calendar_dates', ['service_id,date,exception_type', ...dates.map(d => `all,${d},1`)]);
  put('feed_info', ['feed_publisher_name,feed_version', `X,${name}`]);
  put('trips', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', ...trips.map(t => `7,all,${t.id},Downtown,0,${t.kind}`)]);
  put('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...trips.flatMap(t => (t.kind === 'full' ? FULL : SHORT).map((_, i) => `${t.id},${clock(t.start + 2 * i)},${clock(t.start + 2 * i)},s${i},${i}`))]);
  return dir;
}

/** The old timetable's three days, then whatever the newest recording holds, analysed over `days` days. */
function analyse(newest: 'a day' | 'one night bus' | 'nothing', days: string, firstNight = false) {
  const root = mkdtempSync(join(tmpdir(), 'live-7398w-')), archive = join(root, 'archive'), out = join(root, 'halifax-7-segments.json');
  mkdirSync(archive);
  const old = feed(root, 'old', ['20261127', '20261128', '20261129'], { full: 10, short: 6 }, 0, firstNight);
  const next = feed(root, 'new', ['20261130', '20261201'], { full: 6, short: 12 }, 100);
  for (const [day, name] of [['2026-11-27', 'old'], ['2026-11-28', 'old'], ['2026-11-29', 'old'], ['2026-11-30', 'new']]) {
    const rows = (['full', 'short'] as const).flatMap(kind => Array.from({ length: kind === 'full' ? 7 : 5 }, (_, i) => {
      const ts = Date.parse(`${day}T04:00:00Z`) / 1000 + (8 * 60 + (kind === 'short' ? 10 : 0) + i) * 60;
      return { ts, v: [[kind, `${name}-${kind}-0`, 44.65, lon(i * 500), ts]] };
    }));
    if (firstNight && day === '2026-11-27') for (let i = 0; i < 7; i++) { const ts = Date.parse(`${day}T04:20:00Z`) / 1000 + i * 60; rows.unshift({ ts, v: [['l', 'late', 44.65, lon(i * 500), ts]] }); }
    const night = Date.parse(`${day}T05:00:00Z`) / 1000; // 1 AM in Halifax: still the night before's service
    const kept = name === 'old' || newest === 'a day' ? rows : newest === 'nothing' ? [] : [{ ts: night, v: [['n', 'old-full-9', 44.65, lon(0), night]] }];
    writeFileSync(join(archive, `7-${day}.jsonl`), kept.sort((a, b) => a.ts - b.ts).map(r => JSON.stringify(r)).join('\n'));
  }
  execFileSync('npx', ['tsx', 'scripts/live/live-segment-delay.ts', '--agency', 'halifax', '--gtfs', `${old},${next}`, '--archive', archive, '--route', '7', '--out', out, '--days', days], { encoding: 'utf8' });
  const { v3 } = JSON.parse(readFileSync(out, 'utf8')) as { v3: { patterns: Record<string, { main: boolean; trips: number; stops: unknown[] }[]>; stops: { stopId: string; lonLat: number[] }[] } };
  expect(v3.stops.find(s => s.stopId === 's1')!.lonLat[0]).toBeCloseTo(lon(1000), 5);
  return v3.patterns['0'].map(p => [p.main, p.stops.length, p.trips]);
}

it('figures over the whole window use the timetable most of its days ran on', () => {
  // The old timetable's trips count for three quarters and the next one's for a quarter: 9 and 7.5.
  expect(analyse('a day', '4')).toEqual([[true, 4, 9], [false, 3, 8]]);
}, 60_000);

it.each(['one night bus', 'nothing'] as const)("a newest recording with %s isn't a day of the next timetable", newest => {
  // The TTC's December 5 to 19, 2026: the file for the 20th gave the next timetable a share, and 13 routes' paths changed order.
  expect(analyse(newest, '4')).toEqual([[true, 4, 10], [false, 3, 6]]);
}, 60_000);

it("a night bus out before the first timetable's first day doesn't stop the route", () => {
  // Recordings that start with November 27: the 12:20 AM bus is on November 26's service day, which no timetable covers.
  expect(analyse('a day', '4', true)).toEqual([[true, 4, 10], [false, 3, 8]]);
}, 60_000);
