#!/usr/bin/env npx tsx
/**
 * GTFS diagnostic, step 1 (CIV-5804): its own pipeline command, not a step in the map build. Takes a new GTFS zip
 * and, optionally, the current one as a baseline, reads both the way Atlas processes a feed, and prints the
 * findings: what the release gate would see change, how Atlas had to read the new feed, and odd trips. Every
 * finding is a change to confirm, never an error (pipeline/gtfsDiagnostic.ts).
 *
 * Read-only: reads local zips only, writes nothing to R2 and needs no credentials or Atlas data.
 *
 * Run:
 *   npm run gtfs-diagnostic -- <new.zip> [--baseline <current.zip>] [--slug <slug>] [--today YYYYMMDD] [--json <out.json>] [--md <out.md>]
 *
 * --slug reads both zips with that agency's Atlas settings (config/agencies/<slug>.json): exclusions, renames,
 *   corrections, and the agency's center and names for the wrong-place and name checks. Without it the feeds are
 *   read as any outside feed would be.
 * --today sets the date the feeds are read as of (a past gate case is read on its own date); default: today in the
 *   feed's time zone.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { processGtfsBuffer } from './process-core.js';
import type { ProcessOptions, ProcessResult } from './processTypes.js';
import { agencyProcessOptions, type AgencyFeedConfig } from './agencyFeeds.js';
import { readPreparedFeed } from './preparedFeed.js';
import { peekFeedDates, readFeedTables } from './feedDates.js';
import { refreshedFeedExpiry } from './refreshMeta.js';
import { summarizeArtifact } from './releaseDiffSummary.js';
import { evaluateAgency, type AgencyHome } from './releaseDiffEvaluate.js';
import { configNames } from './agencyIdentity.js';
import { peekAgencyNames } from './feedPeek.js';
import { flagSuspiciousTrips } from './tripFlags.js';
import { agencyTodayYmd } from '../shared/feedAvailability.js';
import { assertKnownFlags, flagValue } from './cliFlags.js';
import { buildDiagnosticReport, diagnosticMarkdown, DIAGNOSTIC_TRIP_RULES, type FeedReading } from './gtfsDiagnostic.js';

const argv = process.argv.slice(2);
const VALUE_FLAGS = ['--baseline', '--slug', '--today', '--json', '--md'] as const;
assertKnownFlags(argv, Object.fromEntries(VALUE_FLAGS.map(f => [f, 'value'])));
const positional = argv.filter((arg, i) => !arg.startsWith('--') && !(VALUE_FLAGS as readonly string[]).includes(argv[i - 1]));
const newPath = positional[0];
const baselinePath = flagValue('--baseline', argv) ?? null;
const slug = flagValue('--slug', argv) ?? null;
const todayArg = flagValue('--today', argv) ?? null;
const jsonOut = flagValue('--json', argv) ?? null;
const mdOut = flagValue('--md', argv) ?? null;

if (!newPath || positional.length > 1) {
  console.error('Usage: npm run gtfs-diagnostic -- <new.zip> [--baseline <current.zip>] [--slug <slug>] [--today YYYYMMDD] [--json <out.json>] [--md <out.md>]');
  process.exit(1);
}
if (todayArg && !/^\d{8}$/.test(todayArg)) throw new Error('--today must be YYYYMMDD');
for (const p of [newPath, baselinePath]) if (p && !existsSync(p)) throw new Error(`No such file: ${p}`);

const config: AgencyFeedConfig | null = slug
  ? JSON.parse(readFileSync(resolve('config/agencies', `${slug}.json`), 'utf8')) as AgencyFeedConfig
  : null;
const options: ProcessOptions = config ? agencyProcessOptions(config) : {};

async function processZip(buf: Buffer): Promise<ProcessResult> {
  return processGtfsBuffer(buf, undefined, options);
}

async function readRaw(buf: Buffer): Promise<Omit<FeedReading, 'directionSplitsMerged'>> {
  const tables = await readFeedTables(buf, config?.excludeRouteShortNames);
  const noDirection = tables.trips.filter(t => (t.direction_id ?? '').trim() === '');
  return {
    calendarRows: tables.calendar.length,
    calendarDateRows: tables.calendarDates.length,
    trips: tables.trips.length,
    tripsWithoutDirection: noDirection.length,
    routesWithoutDirection: new Set(noDirection.map(t => t.route_id)).size,
    tripsWithoutHeadsign: tables.trips.filter(t => (t.trip_headsign ?? '').trim() === '').length,
  };
}

async function main(): Promise<void> {
  const started = Date.now();
  const newBuf = readFileSync(newPath);
  const next = await processZip(newBuf);
  const todayYmd = todayArg ?? agencyTodayYmd({ timezone: next.timezone });
  const nextSummary = summarizeArtifact(next.geojson, next.stopsJson, slug ?? undefined);

  let live = null;
  let liveFeedExpiry: string | null = null;
  if (baselinePath) {
    const baseBuf = readFileSync(baselinePath);
    const base = await processZip(baseBuf);
    live = summarizeArtifact(base.geojson, base.stopsJson, slug ?? undefined);
    const baseDates = await peekFeedDates(baseBuf, config?.excludeRouteShortNames);
    liveFeedExpiry = refreshedFeedExpiry({ feedExpiry: base.feedExpiry, peekedExpiry: baseDates.feedExpiry, todayYmd, calendarExpiry: baseDates.feedExpiry, calendarOnlyEnd: baseDates.calendarOnlyEnd });
  }

  // The service window the way refresh builds it (refreshAgency.ts): kept routes' dates, the recorded end.
  const dates = await peekFeedDates(newBuf, config?.excludeRouteShortNames);
  const rawDates = config?.excludeRouteShortNames?.length ? await peekFeedDates(newBuf) : dates;
  const serviceEnd = refreshedFeedExpiry({ feedExpiry: next.feedExpiry, peekedExpiry: rawDates.feedExpiry, todayYmd, calendarExpiry: dates.feedExpiry, calendarOnlyEnd: dates.calendarOnlyEnd });

  // As refresh builds it (refreshAgency.ts): the config's center and names against the feed's agency names.
  const home: AgencyHome | undefined = config
    ? { center: (config as unknown as { center?: unknown }).center, names: configNames(config as unknown as Record<string, unknown>), feedAgencyNames: await peekAgencyNames(newBuf, config.agencyId) }
    : undefined;

  const gateFlags = evaluateAgency({
    slug: slug ?? basename(newPath),
    live,
    next: nextSummary,
    service: { start: dates.feedStart, end: serviceEnd, calendarEnd: dates.feedExpiry, liveFeedExpiry },
    allowMissingLive: true,
    home,
  }, [], todayYmd);

  // The trips as Atlas readies them (parsed and corrected), for the trip warnings.
  const prepared = await readPreparedFeed(newBuf, undefined, options);
  const trips = flagSuspiciousTrips(prepared.gtfs).filter(f => DIAGNOSTIC_TRIP_RULES.includes(f.rule));
  const reading: FeedReading = { ...(await readRaw(newBuf)), directionSplitsMerged: next.directionSplits?.length ?? 0 };

  const report = buildDiagnosticReport({
    newFile: basename(newPath),
    baselineFile: baselinePath ? basename(baselinePath) : null,
    slug,
    todayYmd,
    gateFlags,
    reading,
    tripFlags: trips,
  });
  const md = diagnosticMarkdown(report);
  const seconds = Math.round((Date.now() - started) / 1000);
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ ...report, seconds }, null, 2) + '\n');
  if (mdOut) writeFileSync(mdOut, md);
  process.stdout.write(md);
  console.error(`Read in ${seconds}s.`);
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
