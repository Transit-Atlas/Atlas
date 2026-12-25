import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Transit-Atlas/Atlas-Internal#2275: Live's own analysis over a made-up week where the timetable changes between Sunday, November 29 and Monday,
// November 30, 2026. A bus out before 6 AM on Monday is on a trip only the new timetable has. `shared` is a trip number both have.
const ROOT = join(import.meta.dirname, '..', '..');
const lon = (m: number) => -63.6 + m / 80_500;
const STOPS = [0, 1000, 2000, 3000];
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;

function feed(root: string, name: string, dates: string[], trips: Record<string, number>): string {
  const dir = join(root, name); mkdirSync(dir);
  const put = (file: string, rows: string[]) => writeFileSync(join(dir, `${file}.txt`), rows.join('\n') + '\n');
  put('routes', ['route_id,route_short_name,route_long_name,route_type', '7,7,Seven,3']);
  put('stops', ['stop_id,stop_name,stop_lat,stop_lon', ...STOPS.map((m, i) => `s${i},Stop ${i},44.65,${lon(m)}`)]);
  put('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...STOPS.map((m, i) => `sh,44.65,${lon(m)},${i}`)]);
  put('calendar_dates', ['service_id,date,exception_type', ...dates.map(d => `all,${d},1`)]);
  put('feed_info', ['feed_publisher_name,feed_version', `X,${name}`]);
  put('trips', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id', ...Object.keys(trips).map(t => `7,all,${t},Downtown,0,sh`)]);
  put('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...Object.entries(trips).flatMap(([t, start]) => STOPS.map((_, i) => `${t},${clock(start + 2 * i)},${clock(start + 2 * i)},s${i},${i}`))]);
  return dir;
}

describe('a bus out before 6 AM on the first morning of a new timetable', () => {
  it('is found in the new timetable, and a late-night bus stays in the old one', () => {
    const root = mkdtempSync(join(tmpdir(), 'live-2275-'));
    const old = feed(root, 'old', ['20261128', '20261129'], { sunday: 10 * 60, night: 24 * 60 + 30, shared: 24 * 60 + 40 });
    const next = feed(root, 'new', ['20261130', '20261201'], { early: 5 * 60 + 30, day: 9 * 60, shared: 5 * 60 + 10 });
    const archive = join(root, 'archive'); mkdirSync(archive);
    // Monday's local clock (UTC-4): each bus drives the line at its trip's times.
    const lines = new Map<string, string[]>();
    const drive = (bus: string, trip: string, startMin: number) => {
      for (let i = 0; i <= 6; i++) {
        const ts = Date.parse('2026-11-30T04:00:00Z') / 1000 + startMin * 60 + i * 60;
        const day = new Date(ts * 1000).toISOString().slice(0, 10);
        (lines.get(day) ?? lines.set(day, []).get(day)!).push(JSON.stringify({ ts, v: [[bus, trip, 44.65, lon(i * 500), ts]] }));
      }
    };
    drive('b0', 'sunday', -14 * 60); drive('b1', 'night', 30); drive('b2', 'shared', 40); drive('b3', 'shared', 5 * 60 + 10); drive('b4', 'early', 5 * 60 + 30); drive('b5', 'day', 9 * 60);
    for (const [day, l] of lines) writeFileSync(join(archive, `7-${day}.jsonl`), l.join('\n'));
    const obs = join(root, 'obs.json');
    execFileSync('npx', ['tsx', 'scripts/live/live-segment-delay.ts', '--agency', 'halifax', '--gtfs', `${old},${next}`, '--archive', archive, '--route', '7', '--out', join(root, 'out.json'), '--days', '3', '--obs-out', obs], { cwd: ROOT, stdio: 'pipe' });
    const got = JSON.parse(readFileSync(obs, 'utf8')) as { runs: { date: string; tripId: string; vehicleId: string }[]; unmatched: unknown[] };
    expect(got.unmatched).toEqual([]);
    expect(got.runs.map(r => `${r.vehicleId} ${r.tripId} ${r.date}`).sort()).toEqual([
      'b0 sunday 2026-11-29', 'b1 night 2026-11-29', 'b2 shared 2026-11-29', 'b3 shared 2026-11-30', 'b4 early 2026-11-30', 'b5 day 2026-11-30',
    ]);
  }, 60_000);
});
