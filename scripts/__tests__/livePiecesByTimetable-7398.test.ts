import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-7398: a trip the timetable writes in two pieces (CIV-5412) on Sunday, November 29, 2026. The next timetable uses the same numbers for other
// pieces: its trip 2 follows trip 9. The Sunday bus on trip 2 is still the second half of trip 1.
const ROOT = join(import.meta.dirname, '..', '..');
const lon = (m: number) => -63.6 + m / 79_300;
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
const START = 10 * 60;

function feed(root: string, name: string, dates: string[], first: string): string {
  const dir = join(root, name); mkdirSync(dir);
  const put = (file: string, rows: string[]) => writeFileSync(join(dir, `${file}.txt`), rows.join('\n') + '\n');
  put('routes', ['route_id,route_short_name,route_long_name,route_type', '7,7,Seven,3']);
  put('stops', ['stop_id,stop_name,stop_lat,stop_lon', ...[0, 1, 2, 3, 4].map(i => `s${i},Stop ${i},44.65,${lon(i * 1000)}`)]);
  put('shapes', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', `a,44.65,${lon(0)},0`, `a,44.65,${lon(2000)},1`, `b,44.65,${lon(2000)},0`, `b,44.65,${lon(4040)},1`]);
  put('calendar_dates', ['service_id,date,exception_type', ...dates.map(d => `all,${d},1`)]);
  put('feed_info', ['feed_publisher_name,feed_version', `X,${name}`]);
  put('trips', ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id,block_id', `7,all,${first},Downtown,0,a,k`, '7,all,2,Downtown,0,b,k']);
  put('stop_times', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence',
    ...[0, 1, 2].map(i => `${first},${clock(START + 2 * i)},${clock(START + 2 * i)},s${i},${i}`), ...[2, 3, 4].map(i => `2,${clock(START + 2 * i)},${clock(START + 2 * i)},s${i},${i}`)]);
  return dir;
}

describe('a trip written in two pieces, before a timetable change', () => {
  it("is joined as its own timetable joins it, whatever the next one uses the number for", () => {
    const root = mkdtempSync(join(tmpdir(), 'live-7398p-'));
    const old = feed(root, 'old', ['20261128', '20261129'], '1'), next = feed(root, 'new', ['20261130', '20261201'], '9');
    const archive = join(root, 'archive'); mkdirSync(archive);
    for (const [day, first] of [['2026-11-29', '1'], ['2026-11-30', '9']]) {
      const base = Date.parse(`${day}T04:00:00Z`) / 1000 + START * 60;
      writeFileSync(join(archive, `7-${day}.jsonl`), Array.from({ length: 17 }, (_, i) => JSON.stringify({ ts: base + i * 30, v: [['b1', i < 8 ? first : '2', 44.65, lon(Math.min(i * 252, 4030)), base + i * 30]] })).join('\n'));
    }
    const obs = join(root, 'obs.json');
    execFileSync('npx', ['tsx', 'scripts/live/live-segment-delay.ts', '--agency', 'halifax', '--gtfs', `${old},${next}`, '--archive', archive, '--route', '7', '--out', join(root, 'out.json'), '--days', '3', '--obs-out', obs], { cwd: ROOT, stdio: 'pipe' });
    const { runs } = JSON.parse(readFileSync(obs, 'utf8')) as { runs: { date: string; tripId: string; stops: unknown[] }[] };
    expect(runs.map(r => [r.date, r.tripId.replace(/^.*:/, ''), r.stops.length])).toEqual([['2026-11-29', '1', 5], ['2026-11-30', '9', 5]]);
  }, 60_000);
});
