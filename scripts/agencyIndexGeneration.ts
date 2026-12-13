/**
 * Shared generators for public/data/index.json and catalog-*.json.
 * Used by the build scripts, the dev server, the test run and check-agency-index-drift.ts. Neither
 * file is committed (CIV-2975): each is generated from config/agencies where it is needed.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildAgencyCatalog } from '../shared/agencyCatalog.js';
import { indexEntryFromConfig } from '../shared/agencyRegistryName.js';
import type { AtlasMode } from '../shared/config.js';
import { SHOWS_PLACES, SHOWS_WORDS } from '../shared/agencyShows.js';

export const CATALOG_MODES: AtlasMode[] = ['public', 'preview', 'beta', 'dev'];

/** Read config/agencies (in order.json order) and return the index.json file contents. */
export function generateAgencyIndex(sourceDir: string): { contents: string; agencies: Array<Record<string, unknown>> } {
  const orderPath = resolve(sourceDir, 'order.json');
  const files = readdirSync(sourceDir)
    .filter(name => name.endsWith('.json'))
    .filter(name => name !== 'order.json');
  const order = files.length > 0 && existsSync(orderPath)
    ? JSON.parse(readFileSync(orderPath, 'utf8')) as string[]
    : files.map(name => name.replace(/\.json$/, '')).sort();
  // Each entry gains its registry `name`, built from the config's name fields (#1245).
  const agencies = order.map(slug => indexEntryFromConfig(JSON.parse(readFileSync(resolve(sourceDir, `${slug}.json`), 'utf8')) as Record<string, unknown>));

  if (agencies.length === 0) throw new Error('No agency source files found');
  const slugs = new Set<unknown>();
  for (const agency of agencies) {
    if (!agency.slug || slugs.has(agency.slug)) throw new Error(`Invalid or duplicate agency slug: ${String(agency.slug)}`);
    slugs.add(agency.slug);
  }

  return { contents: `${JSON.stringify({ agencies }, null, 2)}\n`, agencies };
}

/**
 * Write public/data/index.json and every catalog from config/agencies under `root`, touching only files whose contents
 * change (so a watching dev server or a parallel test worker never sees a half-written or needlessly rewritten file).
 * The same bytes as `npm run build:agency-data`. Returns the paths written.
 */
export function writeAgencyIndexAndCatalogs(root: string): string[] {
  const index = generateAgencyIndex(resolve(root, 'config/agencies'));
  const files: Array<[string, string]> = [[resolve(root, 'public/data/index.json'), index.contents]];
  for (const mode of CATALOG_MODES) files.push([resolve(root, 'public/data', `catalog-${mode}.json`), generateAgencyCatalog(index.agencies, mode).contents]);
  const written: string[] = [];
  for (const [path, contents] of files) {
    if (existsSync(path) && readFileSync(path, 'utf8') === contents) continue;
    writeFileSync(path, contents);
    written.push(path);
  }
  return written;
}

/** Return the catalog-<mode>.json file contents for an agency list. */
export function generateAgencyCatalog(agencies: Array<Record<string, unknown>>, mode: AtlasMode): { contents: string; agencyCount: number } {
  const catalog = buildAgencyCatalog(agencies, mode);
  return { contents: `${JSON.stringify(catalog)}\n`, agencyCount: catalog.agencyCount };
}

/**
 * Every agency's config `shortName`, keyed by its config name, into shared/data/agency-short-names.json. The app uses
 * one only where the agency's own everyday name is too long for a row (CIV-998: "Gary Public Transportation
 * Corporation" → "GPTC"); the feature data carries the config name, so that is the key.
 */
export function generateAgencyShortNames(agencies: Array<Record<string, unknown>>): { contents: string; count: number } {
  const byName: Record<string, string> = {};
  for (const agency of agencies) {
    const short = agency.shortName;
    if (short === undefined) continue;
    if (typeof short !== 'string' || !short.trim() || short !== short.trim()) throw new Error(`${String(agency.slug)}: shortName must be a trimmed non-empty string`);
    byName[String(agency.name).trim()] = short;
  }
  return { contents: `${JSON.stringify({ byName }, null, 2)}\n`, count: Object.keys(byName).length };
}

/**
 * Every agency's config `shows` setting that differs from "public" (CIV-4187; a staged agency, which the refresh writes until its data is live, is "nowhere"), into shared/data/agency-shows.json, the file
 * shared/agencyShows.ts reads (the Workers cannot read config files). Words and places are checked against the shared lists.
 */
export function generateAgencyShows(agencies: Array<Record<string, unknown>>): { contents: string; count: number } {
  const words: readonly string[] = SHOWS_WORDS;
  const places: readonly string[] = [...SHOWS_PLACES, 'default'];
  const byAgency: Record<string, unknown> = {};
  for (const agency of agencies) {
    const shows = agency.staged ? 'nowhere' : agency.shows;
    if (shows === undefined) continue;
    const slug = String(agency.slug);
    if (typeof shows === 'string') {
      if (!words.includes(shows)) throw new Error(`${slug}: shows must be one of ${SHOWS_WORDS.join(', ')}`);
    } else if (shows && typeof shows === 'object' && !Array.isArray(shows)) {
      for (const [place, word] of Object.entries(shows)) {
        if (!places.includes(place)) throw new Error(`${slug}: shows has an unknown place "${place}" (${places.join(', ')})`);
        if (typeof word !== 'string' || !words.includes(word)) throw new Error(`${slug}: shows.${place} must be one of ${SHOWS_WORDS.join(', ')}`);
      }
    } else {
      throw new Error(`${slug}: shows must be one word or an object of places`);
    }
    byAgency[slug] = shows;
  }
  return { contents: `${JSON.stringify({ byAgency }, null, 2)}\n`, count: Object.keys(byAgency).length };
}

/**
 * The time zone of every agency Live knows (CIV-4526), from the agency index (its config's timezoneOverride, else its
 * timezone), into shared/data/agency-timezones.json, the file shared/livePollingConfig.ts reads (the Workers cannot
 * read config files). `slugs` is LIVE_ZONE_SLUGS; an agency with no zone, or no config, is an error.
 */
export function generateAgencyTimezones(agencies: Array<Record<string, unknown>>, slugs: readonly string[]): { contents: string; count: number } {
  const bySlug: Record<string, string> = {};
  for (const slug of [...slugs].sort()) {
    const agency = agencies.find(a => a.slug === slug);
    if (!agency) throw new Error(`${slug}: Live lists it but config/agencies has no such agency`);
    const zone = agency.timezoneOverride || agency.timezone;
    if (typeof zone !== 'string' || !zone) throw new Error(`${slug}: Live needs its time zone (timezone or timezoneOverride)`);
    bySlug[slug] = zone;
  }
  return { contents: `${JSON.stringify({ bySlug }, null, 2)}\n`, count: Object.keys(bySlug).length };
}

/** Route modes a config modeOverrides entry may assign (100 = light rail). */
export const OVERRIDE_MODES = [0, 1, 2, 3, 4, 5, 6, 11, 12, 100, 101] as const;

/**
 * Collect every agency's `modeOverrides` (config/agencies/<slug>.json) into the file shared/modes.ts reads,
 * shared/data/mode-overrides.json. Each entry names the agency's route (routeShortName and/or routeLongName),
 * the GTFS route_type the feed publishes (the override only applies while the feed still says that), the
 * corrected mode and a short reason. Throws on anything malformed so a bad entry fails the build and CI.
 */
export function generateModeOverrides(agencies: Array<Record<string, unknown>>): { contents: string; count: number } {
  const overrides: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (const agency of agencies) {
    const list = agency.modeOverrides;
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw new Error(`${String(agency.slug)}: modeOverrides must be an array`);
    for (const raw of list as Array<Record<string, unknown>>) {
      const where = `${String(agency.slug)} modeOverrides ${JSON.stringify(raw.routeShortName ?? raw.routeLongName)}`;
      const names = ['routeShortName', 'routeLongName'].filter(k => raw[k] !== undefined);
      if (names.length === 0) throw new Error(`${where}: needs routeShortName or routeLongName`);
      for (const k of names) if (typeof raw[k] !== 'string' || !(raw[k] as string).trim() || raw[k] !== (raw[k] as string).trim()) throw new Error(`${where}: ${k} must be a trimmed non-empty string`);
      if (!Number.isInteger(raw.routeType)) throw new Error(`${where}: routeType (the GTFS type being corrected) is required`);
      if (!(OVERRIDE_MODES as readonly unknown[]).includes(raw.mode)) throw new Error(`${where}: mode must be one of ${OVERRIDE_MODES.join(', ')}`);
      if (raw.mode === raw.routeType) throw new Error(`${where}: mode equals routeType, so the override does nothing`);
      if (typeof raw.reason !== 'string' || raw.reason.trim().length < 10) throw new Error(`${where}: reason is required`);
      if (raw.labelOnly !== undefined && raw.labelOnly !== true) throw new Error(`${where}: labelOnly must be true when set`);
      const key = `${String(agency.slug)}|${raw.routeType}|${raw.routeShortName ?? ''}|${raw.routeLongName ?? ''}`;
      if (seen.has(key)) throw new Error(`${where}: duplicate override`);
      seen.add(key);
      overrides.push({
        agencySlug: agency.slug,
        routeType: raw.routeType,
        ...(raw.routeShortName !== undefined ? { routeShortName: raw.routeShortName } : {}),
        ...(raw.routeLongName !== undefined ? { routeLongName: raw.routeLongName } : {}),
        mode: raw.mode,
        reason: raw.reason,
        ...(raw.labelOnly ? { labelOnly: true } : {}),
      });
    }
  }
  return { contents: `${JSON.stringify({ overrides }, null, 2)}\n`, count: overrides.length };
}
