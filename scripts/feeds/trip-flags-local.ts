#!/usr/bin/env npx tsx
/**
 * CIV-3305: print the suspicious-trip flags (CIV-3299) for a folder of GTFS zips. Local and read-only: it reads the
 * zips under the folder and writes one JSON file; no R2, no network, nothing else written. Each flag is for a person to
 * compare with the agency's published timetable, never a confirmed problem.
 *
 *   npx tsx scripts/feeds/trip-flags-local.ts <folder of zips> --out <file.json>
 *
 * Not for a run across every agency: that needs Ryan's separate go-ahead (CIV-3299).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import JSZip from 'jszip';
import { parseCsv } from '../../pipeline/parseGtfs';
import { flagSuspiciousTrips, TRIP_FLAG_CODES, type TripFlag } from '../../pipeline/tripFlags';
import type { GtfsCalendar, GtfsCalendarDate, GtfsFrequency, GtfsRoute, GtfsStop, GtfsStopTime, GtfsTrip } from '../../types/gtfs';

/** Every .zip under a folder, in name order. */
export function zipsIn(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...zipsIn(path));
    else if (name.toLowerCase().endsWith('.zip')) out.push(path);
  }
  return out;
}

async function table<T>(zip: JSZip, file: string): Promise<T[]> {
  const entry = zip.file(new RegExp(`(^|/)${file.replace('.', '\\.')}$`))[0];
  if (!entry) return [];
  return parseCsv<T>(await entry.async('string'));
}

/** A GTFS zip's stops.txt alone (the feed problem watch's stop-location check, CIV-3715). */
export async function stopsFromZip(buf: Buffer): Promise<GtfsStop[]> {
  return table<GtfsStop>(await JSZip.loadAsync(buf), 'stops.txt');
}

export interface FeedFlags { feed: string; trips: number; counts: Record<string, number>; flags: TripFlag[]; error?: string }

/** The tables the trip flags read, from a GTFS zip's bytes (also used by the feed problem watch, CIV-3569). */
export async function flagInputFromZip(buf: Buffer) {
  const zip = await JSZip.loadAsync(buf);
  const [trips, stopTimes, stops, routes, frequencies, calendar, calendarDates] = await Promise.all([
    table<GtfsTrip>(zip, 'trips.txt'), table<GtfsStopTime>(zip, 'stop_times.txt'), table<GtfsStop>(zip, 'stops.txt'), table<GtfsRoute>(zip, 'routes.txt'),
    table<GtfsFrequency>(zip, 'frequencies.txt'), table<GtfsCalendar>(zip, 'calendar.txt'), table<GtfsCalendarDate>(zip, 'calendar_dates.txt'),
  ]);
  return { trips, stopTimes, stops, routes, frequencies, calendar, calendarDates };
}

/** The flags for one GTFS zip. */
export async function flagsForZip(path: string): Promise<FeedFlags> {
  // A zip in a folder named for the agency (../_feeds/<slug>/<date>.zip) is named by that folder.
  const feed = `${basename(resolve(path, '..'))}/${basename(path)}`;
  try {
    const input = await flagInputFromZip(readFileSync(path));
    const { trips } = input;
    const flags = flagSuspiciousTrips(input);
    const counts: Record<string, number> = {};
    for (const f of flags) { const key = `${TRIP_FLAG_CODES[f.rule]} ${f.rule}`; counts[key] = (counts[key] ?? 0) + 1; }
    return { feed, trips: trips.length, counts, flags };
  } catch (error) {
    return { feed, trips: 0, counts: {}, flags: [], error: (error as Error).message };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dir = args[0], outAt = args.indexOf('--out'), out = outAt >= 0 ? args[outAt + 1] : undefined;
  if (!dir || !out) { console.error('usage: npx tsx scripts/feeds/trip-flags-local.ts <folder of zips> --out <file.json>'); process.exit(1); }
  const results: FeedFlags[] = [];
  for (const path of zipsIn(resolve(dir))) {
    const r = await flagsForZip(path);
    results.push(r);
    console.log(`${r.feed}: ${r.error ? `could not read (${r.error})` : `${r.flags.length} flags over ${r.trips} trips ${JSON.stringify(r.counts)}`}`);
  }
  writeFileSync(resolve(out), JSON.stringify({ note: 'Suspicious-trip flags (CIV-3299): for review against each agency\'s published timetable; none is confirmed.', feeds: results }, null, 1));
  console.log(`wrote ${resolve(out)}`);
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('trip-flags-local.ts')) main();
