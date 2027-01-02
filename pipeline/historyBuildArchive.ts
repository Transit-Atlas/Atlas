/**
 * build-history.ts's archive reads: the per-route change files, coverage metadata and trip-duration
 * files under atlas-archive, read in parallel and folded in listed-key order (CIV-1315).
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { storageArchive, type HistoryArchive } from './historyArchivePack.js';
import { runWithConcurrency } from './utils.js';
import { getPeriodKeySortValue, isRefreshRunPeriodKey } from './historyPeriods.js';
import { isPeriodExcluded, type HistoryPeriodExcludes } from './historyRouteConfig.js';
import type { HeadwayByPeriod, PeriodKey } from '../shared/config.js';
import { isGradeReread, loadGradeRereadList } from './historyGradeReread.js';

export type TripDurationEntry = { periodKey: string; durationMinutes: number; stopSequence: string[]; refDate?: string };
// Map: slug → routeShortName → sorted array of change events
export type ArchiveChange = {
  periodKey: string; headway: number; routeLongName?: string; label?: string;
  headwayByPeriod?: HeadwayByPeriod; noTripPeriods?: PeriodKey[]; trunkHeadway?: number; trunkHeadwayByPeriod?: HeadwayByPeriod; geometry?: unknown; processedAt?: string;
  /** CIV-5068: the save holds the CIV-4851 re-read's map grade (historyGradeReread.ts), so it is not read the older way. */
  gradeReread?: true;
};
type Coverage = { coverageYears: number[]; materializeAllPeriods?: boolean };
type ArchiveRead =
  | { kind: 'coverage'; slug: string; coverage: Coverage }
  | { kind: 'change'; slug: string; routeShortName: string; change: ArchiveChange }
  | { kind: 'refresh-run' }
  | { kind: 'failed'; key: string }
  | undefined;

/** Archive files that failed to read, across every read of one build. */
export interface ReadFailures {
  count: number;
  keys: string[];
  record: (key: string) => void;
}

export function newReadFailures(): ReadFailures {
  const failures: ReadFailures = {
    count: 0,
    keys: [],
    record: (key: string) => {
      failures.count++;
      failures.keys.push(key);
    },
  };
  return failures;
}

/** 1b. Trip-duration files: trip-duration/{slug}/{routeKey}/{periodKey}.json, each route's sorted by period. */
export async function readTripDurationRoutes(archive: HistoryArchive = storageArchive): Promise<Record<string, Record<string, TripDurationEntry[]>>> {
  // (separate prefix from history/ so this can never collide with or overwrite
  // a headway snapshot file — see pipeline/backfill-bart-trip-duration.ts)
  const tripDurationKeys = (await archive.list('trip-duration/')).sort();
  console.log(`Found ${tripDurationKeys.length} files in atlas-archive/trip-duration/`);
  const tripDurationRoutes: Record<string, Record<string, TripDurationEntry[]>> = {};
  const tripDurationTasks: (() => Promise<{ slug: string; routeKey: string; entry: TripDurationEntry } | undefined>)[] = [];
  for (const key of tripDurationKeys) {
    const parts = key.split('/');
    if (parts.length !== 4 || !parts[3].endsWith('.json')) continue;
    const [, slug, routeKey, filename] = parts;
    const periodKey = filename.replace('.json', '');
    tripDurationTasks.push(async () => {
      try {
        const raw = await archive.get(key);
        if (!raw) return undefined;
        const data = JSON.parse(raw);
        if (typeof data.durationMinutes !== 'number' || !Array.isArray(data.stopSequence)) return undefined;
        return {
          slug,
          routeKey,
          entry: {
            periodKey,
            durationMinutes: data.durationMinutes,
            stopSequence: data.stopSequence,
            refDate: typeof data.refDate === 'string' ? data.refDate : undefined,
          },
        };
      } catch (err) {
        console.error(`Failed to parse: ${key}`, err);
        return undefined;
      }
    });
  }
  const tripDurationConcurrency = Number(process.env.HISTORY_TRIP_DURATION_CONCURRENCY ?? 10);
  for (const read of await runWithConcurrency(tripDurationTasks, Number.isInteger(tripDurationConcurrency) && tripDurationConcurrency > 0 ? tripDurationConcurrency : 10)) {
    if (read) ((tripDurationRoutes[read.slug] ??= {})[read.routeKey] ??= []).push(read.entry);
  }
  for (const routes of Object.values(tripDurationRoutes)) {
    for (const entries of Object.values(routes)) {
      entries.sort((a, b) => getPeriodKeySortValue(a.periodKey) - getPeriodKeySortValue(b.periodKey));
    }
  }
  return tripDurationRoutes;
}

/** 1. The per-route change files and coverage metadata under history/ (keys already listed and sorted). */
export async function readArchiveChanges(keys: string[], failures: ReadFailures, archive: HistoryArchive = storageArchive) {
  const archiveRoutes: Record<string, Record<string, ArchiveChange[]>> = {};
  const rereadList = loadGradeRereadList();
  const coverageBySlug: Record<string, Coverage> = {};
  let refreshRunSkipped = 0;
  const tasks: (() => Promise<ArchiveRead>)[] = [];
  for (const key of keys) {
    const parts = key.split('/');
    if (parts.length === 3 && parts[0] === 'history' && parts[2] === 'coverage.json') {
      tasks.push(async () => {
        try {
          const raw = await archive.get(key);
          const metadata = JSON.parse(raw ?? '{}');
          const years = metadata.coverageYears;
          if (!Array.isArray(years)) return undefined;
          return {
            kind: 'coverage',
            slug: parts[1],
            coverage: {
              coverageYears: years.filter((year): year is number => Number.isInteger(year)),
              materializeAllPeriods: metadata.materializeAllPeriods === true,
            },
          };
        } catch (err) {
          console.error(`Failed to parse coverage metadata: ${key}`, err);
          return { kind: 'failed', key };
        }
      });
      continue;
    }
    // history/{slug}/{routeShortName}/{periodKey}.json. Route short names can
    // contain '/', so rejoin the middle path segments instead of requiring
    // exactly four segments.
    if (parts.length < 4) continue;
    const slug = parts[1];
    const filename = parts[parts.length - 1];
    const routeShortName = parts.slice(2, -1).join('/');
    if (!filename.endsWith('.json')) continue;
    const periodKey = filename.replace('.json', '');

    tasks.push(async () => {
      try {
        const raw = await archive.get(key);
        if (!raw) {
          console.error(`Failed to read: ${key} (object missing)`);
          return { kind: 'failed', key };
        }
        const data = JSON.parse(raw);
        const h = data.headway;
        if (h == null) return undefined;
        // Rows named by a refresh run's date are hidden until History is rebuilt from archived feeds (#1114).
        if (isRefreshRunPeriodKey(periodKey, data.processedAt)) return { kind: 'refresh-run' };
        return {
          kind: 'change',
          slug,
          routeShortName,
          change: {
            periodKey,
            headway: h,
            routeLongName: data.routeLongName ?? undefined,
            headwayByPeriod: data.headwayByPeriod ?? undefined,
            // CIV-471: periods with no weekday trip at all; files written before it have none (unknown).
            ...(Array.isArray(data.noTripPeriods) ? { noTripPeriods: data.noTripPeriods as PeriodKey[] } : {}),
            ...(typeof data.trunkHeadway === 'number' ? { trunkHeadway: data.trunkHeadway } : {}),
            ...(data.trunkHeadwayByPeriod && typeof data.trunkHeadwayByPeriod === 'object' ? { trunkHeadwayByPeriod: data.trunkHeadwayByPeriod } : {}),
            // v2 dates a file keyed by a feed end date after this year by when it was read (CIV-394).
            processedAt: typeof data.processedAt === 'string' ? data.processedAt : undefined,
            ...(isGradeReread(key, data, rereadList) ? { gradeReread: true as const } : {}),
          },
        };
      } catch (err) {
        console.error(`Failed to parse: ${key}`, err);
        return { kind: 'failed', key };
      }
    });
  }

  const configuredConcurrency = Number(process.env.HISTORY_DOWNLOAD_CONCURRENCY ?? 4);
  const concurrency = Number.isInteger(configuredConcurrency) && configuredConcurrency > 0
    ? configuredConcurrency
    : 4;
  console.log(`Downloading ${tasks.length} history snapshot files in parallel (concurrency ${concurrency})...`);
  // CIV-1481: a route key left out of one archived period (another agency's route in an old feed).
  const periodExcludes = JSON.parse(readFileSync(resolve('config/history-period-excludes.json'), 'utf8')) as HistoryPeriodExcludes;
  for (const read of await runWithConcurrency(tasks, concurrency)) {
    if (!read) continue;
    if (read.kind === 'change' && isPeriodExcluded(periodExcludes, read.slug, read.change.periodKey, read.routeShortName)) continue;
    if (read.kind === 'failed') failures.record(read.key);
    else if (read.kind === 'refresh-run') refreshRunSkipped++;
    else if (read.kind === 'coverage') coverageBySlug[read.slug] = read.coverage;
    else ((archiveRoutes[read.slug] ??= {})[read.routeShortName] ??= []).push(read.change);
  }
  const failedFiles = failures.count;
  const failedKeys = failures.keys;
  console.log(`History archive summary: ${tasks.length - failedFiles}/${tasks.length} files read successfully; ${failedFiles} failed.`);
  console.log(`Hid ${refreshRunSkipped} change files named by a refresh run's date (#1114).`);
  if (failedFiles > 0) {
    console.log(`Failed history keys (first 20): ${failedKeys.slice(0, 20).join(', ')}`);
  }
  return { archiveRoutes, coverageBySlug, concurrency, periodExcludes };
}
