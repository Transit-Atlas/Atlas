import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-7398: a bus around a timetable change (Sunday, November 29 to Monday, November 30, 2026) whose trip number only the other day's timetable has.
// Nobody can say which trip it is on, and rating it on the other day's timetable failed the route, so no day of that agency was saved.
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

describe("a bus on a number only the other day's timetable has", () => {
  it('is on no timetable trip, and the route is still analysed', () => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398n-'));
    const old = feed(root, 'old', ['20261128', '20261129'], { sunday: 10 * 60, dawn: 5 * 60 + 30 });
    const next = feed(root, 'new', ['20261130', '20261201'], { late: 24 * 60 + 45, early: 5 * 60 + 20, day: 9 * 60 });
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
    drive('b0', 'sunday', -14 * 60); drive('b1', 'late', 45); drive('b2', 'dawn', 5 * 60 + 30); drive('b3', 'early', 5 * 60 + 20); drive('b4', 'day', 9 * 60);
    for (const [day, l] of lines) writeFileSync(join(archive, `7-${day}.jsonl`), l.join('\n'));
    const obs = join(root, 'obs.json');
    execFileSync('npx', ['tsx', 'scripts/live/live-segment-delay.ts', '--agency', 'halifax', '--gtfs', `${old},${next}`, '--archive', archive, '--route', '7', '--out', join(root, 'out.json'), '--days', '3', '--obs-out', obs], { cwd: ROOT, stdio: 'pipe' });
    const got = JSON.parse(readFileSync(obs, 'utf8')) as { runs: { date: string; tripId: string; vehicleId: string }[]; unmatched: { date: string; tripId: string; vehicleId: string }[] };
    const line = (r: { date: string; tripId: string; vehicleId: string }) => `${r.vehicleId} ${r.tripId} ${r.date}`;
    // On no trip, a bus's day is the clock's, as for any number no timetable has: before 6 AM, the night before's.
    expect(got.unmatched.map(line).sort()).toEqual(['b1 late 2026-11-29', 'b2 dawn 2026-11-29']);
    expect(got.runs.map(line).sort()).toEqual(['b0 sunday 2026-11-29', 'b3 early 2026-11-30', 'b4 day 2026-11-30']);
  }, 60_000);
});

describe('a route the next timetable leaves out', () => {
  it("is analysed without opening that timetable's whole stop_times.txt, which can be too big to read", () => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398r-'));
    const old = feed(root, 'old', ['20261128', '20261129'], { sunday: 10 * 60 }), next = feed(root, 'new', ['20261130', '20261201'], {});
    rmSync(join(next, 'stop_times.txt'));
    const archive = join(root, 'archive'); mkdirSync(archive);
    for (const [day, trip] of [['2026-11-29', 'sunday'], ['2026-11-30', 'sunday']]) {
      const base = Date.parse(`${day}T04:00:00Z`) / 1000 + 10 * 3600;
      writeFileSync(join(archive, `7-${day}.jsonl`), [0, 1, 2, 3, 4, 5, 6].map(i => JSON.stringify({ ts: base + i * 60, v: [['b0', trip, 44.65, lon(i * 500), base + i * 60]] })).join('\n'));
    }
    const obs = join(root, 'obs.json');
    execFileSync('npx', ['tsx', 'scripts/live/live-segment-delay.ts', '--agency', 'halifax', '--gtfs', `${old},${next}`, '--archive', archive, '--route', '7', '--out', join(root, 'out.json'), '--days', '3', '--obs-out', obs], { cwd: ROOT, stdio: 'pipe' });
    const got = JSON.parse(readFileSync(obs, 'utf8')) as { runs: { date: string }[] };
    expect(got.runs.map(r => r.date)).toEqual(['2026-11-29']);
  }, 60_000);
});
