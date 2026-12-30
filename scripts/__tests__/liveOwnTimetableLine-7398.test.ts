import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-7398: one trip on Sunday, November 29, 2026, with that week's timetable alone and with the next one also loaded. The next one has the same
// stops in the same order, but redraws the line and moves a stop. The day's stop times must not change: they are the old timetable's.
const ROOT = join(import.meta.dirname, '..', '..');
const lon = (m: number) => -63.6 + m / 79_300;
const lat = (m: number) => 44.65 + m / 111_200;
const STOPS = [0, 1000, 2000, 3000, 4000];
const START = 10 * 60;
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;

/** `line` is [metres east, metres north] points; `stops` how far along each stop is. */
function feed(root: string, name: string, dates: string[], line: [number, number][], stops: number[]): string {
  const dir = join(root, name); mkdirSync(dir);
  const put = (file: string, rows: string[]) => writeFileSync(join(dir, `${file}.txt`), rows.join('\n') + '\n');
  put('routes', ['route_id,route_short_name,route_long_name,route_type', '7,7,Seven,3']);
  put('stops', ['stop_id,stop_name,stop_lat,stop_lon', ...stops.map((m, i) => `s${i},Stop ${i},44.65,${lon(m)}`)]);
  put('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...line.map(([e, n], i) => `${name}-line,${lat(n)},${lon(e)},${i}`)]);
  put('calendar_dates', ['service_id,date,exception_type', ...dates.map(d => `all,${d},1`)]);
  put('feed_info', ['feed_publisher_name,feed_version', `X,${name}`]);
  put('trips', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', `7,all,${name}-trip,Downtown,0,${name}-line`]);
  put('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...stops.map((_, i) => `${name}-trip,${clock(START + 2 * i)},${clock(START + 2 * i)},s${i},${i}`)]);
  return dir;
}

function stopTimes(root: string, name: string, feeds: string[], archive: string) {
  const obs = join(root, `${name}.json`);
  execFileSync('npx', ['tsx', 'scripts/live/live-segment-delay.ts', '--agency', 'halifax', '--gtfs', feeds.join(','), '--archive', archive, '--route', '7', '--out', join(root, `${name}-out.json`), '--days', '3', '--obs-out', obs], { cwd: ROOT, stdio: 'pipe' });
  return (JSON.parse(readFileSync(obs, 'utf8')) as { runs: { date: string; tripId: string; stops: unknown[] }[] }).runs;
}

describe('a day before a timetable change, read with both timetables loaded', () => {
  it('keeps every stop time it has with its own timetable alone', () => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398-'));
    const straight: [number, number][] = [...STOPS, 4040].map(m => [m, 0]);
    const old = feed(root, 'old', ['20261128', '20261129'], straight, STOPS);
    // The line now ends 30 m sooner, too soon after the last stop for a bus to be seen leaving it, and the middle stop is 40 m further on.
    const next = feed(root, 'new', ['20261130', '20261201'], [[0, 6], [1000, 6], [2000, 6], [3000, 6], [4010, 6]], [0, 1000, 2040, 3000, 4000]);
    const archive = join(root, 'archive'); mkdirSync(archive);
    // From the first stop to 30 m past the last, a position every 30 seconds. The next day's bus brings the next timetable in.
    for (const [day, trip] of [['2026-11-29', 'old-trip'], ['2026-11-30', 'new-trip']]) {
      const base = Date.parse(`${day}T04:00:00Z`) / 1000 + START * 60;
      const pings = Array.from({ length: 17 }, (_, i) => ({ ts: base + i * 30, m: Math.min(i * 252, 4030) }));
      writeFileSync(join(archive, `7-${day}.jsonl`), pings.map(({ ts, m }) => JSON.stringify({ ts, v: [['b1', trip, 44.65, lon(m), ts]] })).join('\n'));
    }
    const alone = stopTimes(root, 'alone', [old], archive);
    const both = stopTimes(root, 'both', [old, next], archive);
    expect(alone).toHaveLength(1);
    expect(alone[0].stops).toHaveLength(5);
    expect(both.map(r => r.date)).toEqual(['2026-11-29', '2026-11-30']);
    expect(both[0].stops).toHaveLength(5);
    expect(both[0]).toEqual(alone[0]);
  }, 60_000);
});
