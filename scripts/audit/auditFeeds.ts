/**
 * CIV-4058: the setup the read-only frequency audits share (audit-edge-gap-amounts, audit-edge-gap-impact,
 * audit-frequency-bias, audit-frequency-candidates), in one place. Local reads only; nothing here writes.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import JSZip from 'jszip';
import { DEFAULT_CRITERIA } from '../../pipeline/defaults';
import { parseCsv } from '../../pipeline/parseGtfs';
import { computeRawDepartures } from '../../pipeline/transit-phase1';
import { nearMissGrace } from '../../shared/rules/frequency';
import { determineTier } from '../../shared/tierDeterminer';
import { DAY_TO_TYPE, type GtfsData, type RawRouteDepartures } from '../../types/gtfs';

/** A GTFS text file's rows through the shared CSV parser (CIV-5850): every value trimmed, BOM and quoted headers read as written. */
export const parseGtfsCsv = (text: string): any[] => parseCsv<any>(text);

/** Every GTFS zip under a folder, at any depth. */
export const gtfsZips = (dir: string): string[] => readdirSync(dir, { recursive: true })
  .filter((path): path is string => typeof path === 'string' && path.endsWith('.zip'))
  .map(path => join(dir, path));

/** A GTFS zip's tables the audits read (no shapes), or null when the zip can't be read. */
export async function readGtfsZip(archive: string): Promise<GtfsData | null> {
  try {
    const zip = await JSZip.loadAsync(readFileSync(archive));
    const get = async (name: string) => {
      const file = zip.file(name);
      return file ? parseGtfsCsv(await file.async('text')) : [];
    };
    return {
      routes: await get('routes.txt'),
      trips: await get('trips.txt'),
      stops: await get('stops.txt'),
      stopTimes: await get('stop_times.txt'),
      calendar: await get('calendar.txt'),
      calendarDates: await get('calendar_dates.txt'),
      frequencies: await get('frequencies.txt'),
      agencies: await get('agency.txt'),
      shapes: [],
    } as unknown as GtfsData;
  } catch {
    return null;
  }
}

/** readGtfsZip with the feed's first agency name (else the zip's file name). */
export async function readGtfsZipWithAgency(archive: string): Promise<{ data: GtfsData; agency: string } | null> {
  const data = await readGtfsZip(archive);
  return data ? { data, agency: data.agencies?.[0]?.agency_name ?? basename(archive, '.zip') } : null;
}

/** The edge-gap audits' amount rules both run (audit-edge-gap-impact adds its own after these). */
/** A window's tier under the pipeline's default criteria (CIV-5216: the audits' one copy of this call). */
export const defaultCriteriaTier = (times: readonly number[], tiers: number[], violationPercentByTier?: Record<number, number>): string => determineTier(
  times.slice(1).map((time, index) => time - times[index]),
  times.length,
  times[times.length - 1] - times[0],
  tiers,
  DEFAULT_CRITERIA.graceMinutes,
  DEFAULT_CRITERIA.maxGraceViolations,
  DEFAULT_CRITERIA.gracePercent,
  DEFAULT_CRITERIA.violationPercent,
  violationPercentByTier,
);

export const EDGE_GAP_AMOUNT_RULES: Record<string, (tier: number) => number> = {
  '+5 minutes': tier => tier + 5,
  '+10 minutes': tier => tier + 10,
  '+15 minutes': tier => tier + 15,
  '+20 minutes': tier => tier + 20,
  '+10%': tier => tier * 1.10,
  '+15%': tier => tier * 1.15,
  '+20%': tier => tier * 1.20,
  '+25%': tier => tier * 1.25,
  '+50%': tier => tier * 1.50,
  'current max(5, 15%)': tier => tier + nearMissGrace(tier),
};

/**
 * A day's departures inside its day type's time window; all of them, sorted, when fewer than two fall inside. Empty with
 * no day config. The one reading of the window the audits share (serviceWindow, audit-frequency-bias and
 * audit-frequency-candidates each typed it).
 */
export function windowedDepartureTimes(raw: RawRouteDepartures): number[] {
  const dayType = DAY_TO_TYPE[raw.day];
  const dayConfig = DEFAULT_CRITERIA.dayTypes[dayType];
  if (!dayConfig) return [];
  let times = raw.departureTimes.filter(time => time >= dayConfig.timeWindow.start && time <= dayConfig.timeWindow.end);
  if (times.length < 2) times = [...raw.departureTimes].sort((a, b) => a - b);
  return times;
}

/**
 * A day's departures inside its day type's time window (all of them, sorted, when fewer than two fall inside), and whether
 * each end is the day's real first or last trip. Null with no day config or fewer than two departures.
 */
export function serviceWindow(raw: RawRouteDepartures): { times: number[]; actualOpening: boolean; actualClosing: boolean } | null {
  const times = windowedDepartureTimes(raw);
  if (times.length < 2) return null;
  return {
    times,
    actualOpening: !raw.departureTimes.some(time => time < times[0]),
    actualClosing: !raw.departureTimes.some(time => time > times[times.length - 1]),
  };
}

/** CIV-4865: the running counts an edge-gap audit reports. */
export type EdgeGapCounts = { feedsWithRows: number; skipped: number; rawRows: number; periods: number };

/**
 * CIV-4865: the edge-gap audits' shared loader. Reads each archive, works out its raw departures, and yields every route
 * period with a service window of at least 4 times and a known day type, counting as it goes (a feed that fails to read
 * or to compute is skipped). audit-edge-gap-amounts and audit-edge-gap-impact both read their periods through it.
 */
export async function* edgeGapPeriods(archives: readonly string[], counts: EdgeGapCounts) {
  for (let index = 0; index < archives.length; index++) {
    if (index % 25 === 0) console.error(`processed ${index}/${archives.length}`);
    const data = await readGtfsZip(archives[index]);
    if (!data) { counts.skipped++; continue; }
    let rawRowsForFeed: RawRouteDepartures[];
    try {
      rawRowsForFeed = computeRawDepartures(data);
    } catch {
      counts.skipped++;
      continue;
    }
    if (rawRowsForFeed.length) counts.feedsWithRows++;
    counts.rawRows += rawRowsForFeed.length;
    const routeNames = new Map((data.routes ?? []).map((route: any) => [route.route_id, route.route_short_name || route.route_id]));
    for (const raw of rawRowsForFeed) {
      const window = serviceWindow(raw);
      if (!window || window.times.length < 4) continue;
      counts.periods++;
      const dayType = DAY_TO_TYPE[raw.day];
      const dayConfig = DEFAULT_CRITERIA.dayTypes[dayType];
      if (!dayConfig) continue;
      yield { index, archive: archives[index], routeNames, raw, window, dayType, dayConfig };
    }
  }
}
