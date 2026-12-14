/**
 * CIV-2033: writes one trip-times file per route (`<slug>-<route>-trips.json`, shared/tripTimes.ts) from an agency's
 * timetable folders, for the Live cloud reader to measure how late a vehicle left its last stop. Run by the daily Studio
 * Live job (scripts/studio/studio-live-cloud.ts) on the timetables it already downloads. With several folders (a timetable
 * change inside the window), every folder's trips go in, the newest folder's last, so a trip id in two keeps the newest.
 *
 *   npx tsx scripts/live/live-trip-times.ts --agency <slug> --gtfs <dir>[,<dir>...] --out <dir>
 *
 * Prints counts only (the repository is public; the Studio job's log must name no agency or route).
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { createInterface } from 'readline';
import { join } from 'path';
import { readCsv } from './live-agency-summary';
import { addStopTime, buildRouteTripTimes, routeTripTimesFile, type RouteTripTimes, type TimesByTrip } from '../../shared/tripTimes';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { arg } from '../lib/cliArg';

assertKnownFlags(process.argv.slice(2), { '--agency': 'value', '--gtfs': 'value', '--out': 'value' });
const slug = arg('--agency');
const dirs = arg('--gtfs')?.split(',').filter(Boolean) ?? [];
const out = arg('--out');
if (!slug || !dirs.length || !out) throw new Error('Usage: --agency <slug> --gtfs <dir>[,<dir>...] --out <dir>');

const read = (dir: string, file: string) => (existsSync(join(dir, file)) ? readCsv(readFileSync(join(dir, file), 'utf8')) : []);
/** One CSV line's fields, quotes honoured. */
function csvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { cells.push(cur); cur = ''; }
    else cur += c;
  }
  cells.push(cur);
  return cells;
}
/** stop_times.txt line by line: TTC's is too big to read whole. */
async function readTimes(dir: string): Promise<TimesByTrip> {
  const times: TimesByTrip = new Map();
  const file = join(dir, 'stop_times.txt');
  if (!existsSync(file)) return times;
  let head: string[] | null = null;
  for await (const raw of createInterface({ input: createReadStream(file) })) {
    const line = raw.replace(/^\uFEFF/, '').replace(/\r$/, '');
    if (!line) continue;
    const cells = line.includes('"') ? csvLine(line) : line.split(',');
    if (!head) { head = cells.map(c => c.trim()); continue; }
    const row: Record<string, string> = {};
    head.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    addStopTime(times, row);
  }
  return times;
}
const merged = new Map<string, RouteTripTimes>();
for (const dir of [...dirs].sort()) {
  for (const f of buildRouteTripTimes(slug, { routes: read(dir, 'routes.txt'), trips: read(dir, 'trips.txt'), timesByTrip: await readTimes(dir), stops: read(dir, 'stops.txt'), shapes: read(dir, 'shapes.txt') })) {
    const had = merged.get(f.route);
    merged.set(f.route, had ? { ...f, stops: { ...had.stops, ...f.stops }, patterns: { ...had.patterns, ...f.patterns }, trips: { ...had.trips, ...f.trips } } : f);
  }
}
mkdirSync(out, { recursive: true });
for (const f of merged.values()) writeFileSync(join(out, routeTripTimesFile(slug, f.route)!), JSON.stringify(f));
// A log line: how many trip records were written, not service combined across branches.
const written = [...merged.values()].flatMap(f => Object.keys(f.trips));
console.log(`Trip times: ${merged.size} route files, ${written.length} trips.`);
