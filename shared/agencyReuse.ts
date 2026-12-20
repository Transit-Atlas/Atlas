/**
 * CIV-6370: which release holds each agency's files.
 *
 * Every release uploads all of its agencies' files (about 6.7k), though most match the release before apart from the
 * release stamp. To stop that, a release pointer (`atlas/release.json`, and each release's own manifest) may name, in
 * `agencyReuse`, the earlier release whose `agencies/` folder holds an agency's files: slug -> release id. An agency it
 * doesn't name is in the pointer's own release, as always. Phase 1 (this file and its readers) only teaches every reader
 * to follow the map; releases still write every agency themselves and name none. Phase 2 starts filling it in.
 *
 * Every reader of a release's agency files takes the key from here, never from `agencyPrefix` directly, so a reused
 * agency is read where it lives.
 */
import { AGENCY_DAY_SUFFIXES } from './agencyDayFiles';
import { releaseAgenciesPrefix, STRETCHES_SUFFIX } from './rules/paths';

/** The pointer fields that say where an agency's files are. */
export interface AgencyFilePointer {
  releaseId: string;
  agencyPrefix: string;
  /** Slug -> the earlier release whose agencies/ folder holds that agency's files. Absent: every agency is in this release. */
  agencyReuse?: Readonly<Record<string, string>>;
}

const RELEASE_ID = /^release-[a-z0-9]+$/;

/** The release whose agencies/ folder holds `slug`'s files. */
export function agencyHolder(pointer: AgencyFilePointer, slug: string): string {
  const holder = pointer.agencyReuse?.[slug];
  return holder && holder !== pointer.releaseId ? holder : pointer.releaseId;
}

/** The folder (no trailing slash) holding `slug`'s files: the pointer's own agencyPrefix, or the holder's agencies/ folder. */
export function agencyPrefixFor(pointer: AgencyFilePointer, slug: string): string {
  const holder = agencyHolder(pointer, slug);
  return holder === pointer.releaseId ? pointer.agencyPrefix.replace(/\/$/, '') : releaseAgenciesPrefix(holder);
}

/**
 * The bucket key of one of `slug`'s files. `suffix` is what follows the slug in the file name ('' for the route file,
 * '-sections', '-stop-edges', '-stretches', a day file's part), `.json` added.
 */
export function agencyFileKey(pointer: AgencyFilePointer, slug: string, suffix = ''): string {
  return `${agencyPrefixFor(pointer, slug)}/${slug}${suffix}.json`;
}

/** The release ids a pointer's agencyReuse names (other than its own), so prune and rollback keep them. */
export function agencyReuseHolders(pointer: Partial<AgencyFilePointer> | null | undefined): string[] {
  const own = pointer?.releaseId;
  return [...new Set(Object.values(pointer?.agencyReuse ?? {}))].filter(id => id !== own).sort();
}

/** Why a pointer's agencyReuse can't be followed, or null. Each holder must be an earlier-looking release id. */
export function agencyReuseError(value: { agencyReuse?: unknown } | null | undefined): string | null {
  const map = value?.agencyReuse;
  if (map === undefined) return null;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return 'agencyReuse is not a slug -> release id map.';
  const bad = Object.entries(map as Record<string, unknown>).filter(([slug, id]) => !slug || typeof id !== 'string' || !RELEASE_ID.test(id));
  return bad.length ? `agencyReuse names no valid release for ${bad.map(([slug]) => slug || '(empty slug)').join(', ')}.` : null;
}

/** What can follow a slug in an agency file's name (before `.json`), other than nothing (the route file). */
export const AGENCY_FILE_SUFFIXES: readonly string[] = ['-stops', '-corridors', '-sections', '-stop-edges', STRETCHES_SUFFIX, ...AGENCY_DAY_SUFFIXES];

/** The agency an agencies/ folder file belongs to (`<slug>-day-weekday.json` -> `<slug>`), or null for a name that isn't `<slug><suffix>.json`. */
export function agencySlugOfFile(name: string): string | null {
  const m = /^(.+)\.json$/.exec(name);
  if (!m) return null;
  const suffix = AGENCY_FILE_SUFFIXES.filter(s => m[1].endsWith(s) && m[1].length > s.length).sort((a, b) => b.length - a.length)[0];
  return suffix ? m[1].slice(0, -suffix.length) : m[1];
}
