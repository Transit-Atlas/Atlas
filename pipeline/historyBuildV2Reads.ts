/**
 * build-history.ts's v2 reads (ATLAS_HISTORY_V2=1): the per-period sidecars under history-v2/ (with their
 * superseding copies) and the route shapes under history-v2-shapes/, plus any local --local-archive copies.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { resolve } from 'path';
import { storageArchive, type HistoryArchive } from './historyArchivePack.js';
import { runWithConcurrency } from './utils.js';
import { latestSupersedingKeys, SUPERSEDING_PREFIX } from './historyV2.js';
import type { HistoryV2Sidecar, HistoryPeriodShapes } from '../shared/historyV2.js';
import { readByMainStretch } from './historySwitchOff.js';
import { holidayDropFor, repickedFor, type HolidayPeriodDrop, type RepickedPeriod } from './historyRefQuality.js';
import { isPeriodExcluded, type HistoryPeriodExcludes } from './historyRouteConfig.js';
import type { ReadFailures } from './historyBuildArchive.js';

/** `olderReading` (CIV-4851): the sidecar has no `reading` mark, or a false one (historySwitchOff.ts), so its figures were read the older way. */
export type SidecarRouteEntry = { periodKey: string; v2: HistoryV2Sidecar['routes'][string] & { refDate: string; olderReading?: true } };

/** Archive keys under a v2 prefix, plus any local ones from --local-archive (CIV-415). */
/**
 * CIV-6037: which reading stands for a period that has a superseding file. The latest superseding file stands in for the
 * first one (CIV-3209), except when it was read the older way and the first file has since been re-read the map's way
 * (history-rebuild.yml, CIV-4374): a superseding file copies the mark of the file it was built from, so an unmarked one
 * is older than a marked first file, and keeping it would hide the re-read.
 */
export function periodReading<T extends { sc?: HistoryV2Sidecar; mainStretch?: boolean }>(original: T, superseding: { sc: HistoryV2Sidecar; mainStretch: boolean }): { sc?: HistoryV2Sidecar; mainStretch?: boolean } {
  if (original.mainStretch && !superseding.mainStretch) return { sc: original.sc, mainStretch: true };
  return superseding;
}

async function listV2Archive(prefix: string, localArchive: string | null, archive: HistoryArchive): Promise<string[]> {
  const keys = new Set(await archive.list(prefix));
  if (localArchive && existsSync(resolve(localArchive, prefix))) {
    for (const slug of readdirSync(resolve(localArchive, prefix))) {
      const dir = resolve(localArchive, prefix, slug);
      if (!statSync(dir).isDirectory()) continue;
      for (const f of readdirSync(dir)) if (f.endsWith('.json')) keys.add(`${prefix}${slug}/${f}`);
    }
  }
  return [...keys];
}
/** A v2 archive object, the local --local-archive copy first (CIV-415). */
async function getV2Archive(key: string, localArchive: string | null, archive: HistoryArchive): Promise<string | null> {
  if (localArchive && existsSync(resolve(localArchive, key))) return readFileSync(resolve(localArchive, key), 'utf8');
  return archive.get(key);
}

/** 1c. v2 sidecars, with the holiday-week periods left out and the re-picked ones noted. */
export async function readV2Sidecars(v2: boolean, localArchive: string | null, concurrency: number, periodExcludes: HistoryPeriodExcludes, failures: ReadFailures, archive: HistoryArchive = storageArchive) {
  // Joined to the per-route change files by period key, never by label.
  const sidecarRoutes: Record<string, Record<string, SidecarRouteEntry[]>> = {};
  const sidecarSupplementalPeriods: Record<string, Record<string, string[]>> = {};
  // v2: sidecar periods whose reference date is a holiday-week date are left out whole (and their
  // same-period change files with them: they were read from the same date).
  const holidayDrops: HolidayPeriodDrop[] = [];
  const repickedPeriods: RepickedPeriod[] = [];
  const holidayPeriods: Record<string, Set<string>> = {};
  // Each sidecar period's in-service date, so a trip-duration file with the same period key can be
  // dated by when its feed ran, not when it ends (CIV-1124).
  const sidecarRefDates: Record<string, Record<string, string>> = {};
  const sidecarKeys = !v2 ? [] : (await listV2Archive('history-v2/', localArchive, archive)).filter(k => k.split('/').length === 3 && k.endsWith('.json')).sort();
  if (v2) console.log(`Found ${sidecarKeys.length} v2 sidecar files in atlas-archive/history-v2/`);
  type SidecarRead = { key: string; sc?: HistoryV2Sidecar; mainStretch?: boolean; failed?: boolean };
  const sidecarReads = await runWithConcurrency(sidecarKeys.map(key => async (): Promise<SidecarRead> => {
    try {
      const raw = await getV2Archive(key, localArchive, archive);
      if (!raw) return { key, failed: true };
      const sc = JSON.parse(raw) as HistoryV2Sidecar;
      return sc.version === 2 && sc.routes ? { key, sc, mainStretch: readByMainStretch(raw, sc) } : { key };
    } catch (err) {
      console.error(`Failed to parse sidecar: ${key}`, err);
      return { key, failed: true };
    }
  }), concurrency);
  // CIV-3209: a period read again with different figures has superseding sidecars beside its first one; the latest
  // stands in for it (the first file is never changed). Flag-gated like the sidecars.
  const supersedingByPeriod = !v2 ? new Map<string, string>() : latestSupersedingKeys(await listV2Archive(SUPERSEDING_PREFIX, localArchive, archive));
  if (v2) console.log(`Found ${supersedingByPeriod.size} superseded v2 periods in atlas-archive/${SUPERSEDING_PREFIX}`);
  await runWithConcurrency(sidecarReads.map(read => async () => {
    if (!read.sc) return;
    const latest = supersedingByPeriod.get(`${read.key.split('/')[1]}/${read.key.split('/')[2].replace('.json', '')}`);
    if (!latest) return;
    try {
      const raw = await getV2Archive(latest, localArchive, archive);
      const sc = raw ? JSON.parse(raw) as HistoryV2Sidecar : null;
      if (raw && sc?.version === 2 && sc.routes) Object.assign(read, periodReading(read, { sc, mainStretch: readByMainStretch(raw, sc) }));
      else failures.record(latest);
    } catch (err) {
      console.error(`Failed to parse superseding sidecar: ${latest}`, err);
      failures.record(latest);
    }
  }), concurrency);
  for (const { key, sc, mainStretch, failed } of sidecarReads) {
    if (failed) failures.record(key);
    if (!sc) continue;
    const slug = key.split('/')[1];
    const periodKey = key.split('/')[2].replace('.json', '');
    if (typeof sc.refDate === 'string') (sidecarRefDates[slug] ??= {})[periodKey] = sc.refDate;
    const holidayDrop = holidayDropFor(slug, periodKey, sc);
    if (holidayDrop) {
      holidayDrops.push(holidayDrop);
      (holidayPeriods[slug] ??= new Set()).add(periodKey);
      continue;
    }
    const repicked = repickedFor(slug, periodKey, sc);
    if (repicked) repickedPeriods.push(repicked);
    for (const url of Object.keys(sc.supplementalRoutes ?? {})) ((sidecarSupplementalPeriods[slug] ??= {})[url] ??= []).push(periodKey);
    for (const [routeKey, rec] of Object.entries(sc.routes)) {
      if (isPeriodExcluded(periodExcludes, slug, periodKey, routeKey)) continue;
      ((sidecarRoutes[slug] ??= {})[routeKey] ??= []).push({ periodKey, v2: { ...rec, refDate: sc.refDate, ...(mainStretch ? {} : { olderReading: true as const }) } });
    }
  }
  return { sidecarRoutes, sidecarSupplementalPeriods, holidayDrops, repickedPeriods, holidayPeriods, sidecarRefDates };
}

/** 1d. v2 route shapes: history-v2-shapes/{slug}/{periodKey}.json (written only by the v2 backfill with --shapes). */
export async function readV2Shapes(v2: boolean, localArchive: string | null, failures: ReadFailures, archive: HistoryArchive = storageArchive): Promise<Record<string, Map<string, HistoryPeriodShapes>>> {
  // Flag-gated like the sidecars: unset, nothing is listed or read.
  const shapePeriods: Record<string, Map<string, HistoryPeriodShapes>> = {};
  const shapeKeys = !v2 ? [] : (await listV2Archive('history-v2-shapes/', localArchive, archive)).filter(k => k.split('/').length === 3 && k.endsWith('.json')).sort();
  if (v2) console.log(`Found ${shapeKeys.length} v2 shape files in atlas-archive/history-v2-shapes/`);
  type ShapeRead = { key: string; ps?: HistoryPeriodShapes; failed?: boolean };
  const shapeReads = await runWithConcurrency(shapeKeys.map(key => async (): Promise<ShapeRead> => {
    try {
      const raw = await getV2Archive(key, localArchive, archive);
      if (!raw) return { key, failed: true };
      const ps = JSON.parse(raw) as HistoryPeriodShapes;
      return ps.version === 1 && ps.routes ? { key, ps } : { key };
    } catch (err) {
      console.error(`Failed to parse shapes: ${key}`, err);
      return { key, failed: true };
    }
  }), 8);
  for (const { key, ps, failed } of shapeReads) {
    if (failed) failures.record(key);
    if (ps) (shapePeriods[key.split('/')[1]] ??= new Map()).set(key.split('/')[2].replace('.json', ''), ps);
  }
  return shapePeriods;
}
