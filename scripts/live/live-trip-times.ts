/**
 * CIV-2033: writes one trip-times file per route (`<slug>-<route>-trips.json`, shared/tripTimes.ts) from an agency's
 * timetable folders, for the Live cloud reader to measure how late a vehicle left its last stop. Run by the daily Studio
 * Live job (scripts/studio/studio-live-cloud.ts) on the timetables it already downloads. With several folders (a timetable
 * change inside the window), every folder's trips go in (mergeRouteTripTimes, shared/tripTimes.ts): a trip id in two keeps
 * the newest folder's trip, and a trip only an older folder has keeps that folder's pattern and stop names.
 *
 *   npx tsx scripts/live/live-trip-times.ts --agency <slug> --gtfs <dir>[,<dir>...] --out <dir>
 *
 * Prints counts only (the repository is public; the Studio job's log must name no agency or route).
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { readCsv } from './live-agency-summary';
import { parseCsvStream } from '../../pipeline/parseGtfs';
import { addStopTime, buildRouteTripTimes, mergeRouteTripTimes, routeTripTimesFile, type RouteTripTimes, type TimesByTrip } from '../../shared/tripTimes';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { arg } from '../lib/cliArg';
import { loadLiveAgencyConfig } from './live-agency-config';

const read = (dir: string, file: string) => (existsSync(join(dir, file)) ? readCsv(readFileSync(join(dir, file), 'utf8')) : []);
/** stop_times.txt through the streaming parser: TTC's is too big to read whole, and a quoted newline stays in its field (CIV-5850). */
export async function readTimes(dir: string): Promise<TimesByTrip> {
  const times: TimesByTrip = new Map();
  const file = join(dir, 'stop_times.txt');
  if (!existsSync(file)) return times;
  for (const row of await parseCsvStream<Record<string, string>>(createReadStream(file))) addStopTime(times, row);
  return times;
}

async function main() {
  assertKnownFlags(process.argv.slice(2), { '--agency': 'value', '--gtfs': 'value', '--out': 'value' });
  const slug = arg('--agency');
  const dirs = arg('--gtfs')?.split(',').filter(Boolean) ?? [];
  const out = arg('--out');
  if (!slug || !dirs.length || !out) throw new Error('Usage: --agency <slug> --gtfs <dir>[,<dir>...] --out <dir>');

  const folders: RouteTripTimes[][] = [];
  // CIV-6504: each stop's map id goes in the file (mapIds) where the Live timetable keys stops its own way (the TTC's).
  const codes = loadLiveAgencyConfig(slug).timetableStopCodes;
  for (const dir of [...dirs].sort()) folders.push(buildRouteTripTimes(slug, { routes: read(dir, 'routes.txt'), trips: read(dir, 'trips.txt'), timesByTrip: await readTimes(dir), stops: read(dir, 'stops.txt'), shapes: read(dir, 'shapes.txt') }, codes));
  const merged = new Map(mergeRouteTripTimes(folders).map(f => [f.route, f]));
  mkdirSync(out, { recursive: true });
  for (const f of merged.values()) writeFileSync(join(out, routeTripTimesFile(slug, f.route)!), JSON.stringify(f));
  // A log line: how many trip records were written, not service combined across branches.
  const written = [...merged.values()].flatMap(f => Object.keys(f.trips));
  console.log(`Trip times: ${merged.size} route files, ${written.length} trips.`);
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('live-trip-times.ts')) main();
