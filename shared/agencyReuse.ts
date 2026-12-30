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
 *
 * CIV-7950: the map may also name one file by its name (`ttc-sections.json` -> release id), where another release than the
 * agency's holds it. That comes before the agency's own entry, and may be the pointer's own id: only that file changed, so
 * only it was sent. Never the route file: the agency's entry always says where that is.
 */
import { AGENCY_DAY_SUFFIXES } from './agencyDayFiles';
import { releaseAgenciesPrefix, STRETCHES_SUFFIX } from './rules/paths';

/** The pointer fields that say where an agency's files are. */
export interface AgencyFilePointer {
  releaseId: string;
  agencyPrefix: string;
  /** Slug, or one file's name, -> the release whose agencies/ folder holds that agency's files, or that file. Absent: every agency is in this release. */
  agencyReuse?: Readonly<Record<string, string>>;
}

/** The release whose agencies/ folder holds one of `slug`'s files: its route file, or the one with this `suffix`. */
export function agencyHolder(pointer: AgencyFilePointer, slug: string, suffix = ''): string {
  const holder = (suffix && pointer.agencyReuse?.[`${slug}${suffix}.json`]) || pointer.agencyReuse?.[slug];
  return holder && holder !== pointer.releaseId ? holder : pointer.releaseId;
}

/** The folder (no trailing slash) holding that file of `slug`'s: the pointer's own agencyPrefix, or the holder's agencies/ folder. */
export function agencyPrefixFor(pointer: AgencyFilePointer, slug: string, suffix = ''): string {
  const holder = agencyHolder(pointer, slug, suffix);
  return holder === pointer.releaseId ? pointer.agencyPrefix.replace(/\/$/, '') : releaseAgenciesPrefix(holder);
}

/**
 * The bucket key of one of `slug`'s files. `suffix` is what follows the slug in the file name ('' for the route file,
 * '-sections', '-stop-edges', '-stretches', a day file's part), `.json` added.
 */
export function agencyFileKey(pointer: AgencyFilePointer, slug: string, suffix = ''): string {
  return `${agencyPrefixFor(pointer, slug, suffix)}/${slug}${suffix}.json`;
}

/** CIV-7950: what the site's /api/version lists in `reads` once its pages read a file named on its own; a release names one only then. */
export const SITE_READS_NAMED_FILES = 'agency-files-by-name';

/** The release ids a pointer's agencyReuse names (other than its own), so prune and rollback keep them. */
export function agencyReuseHolders(pointer: Partial<AgencyFilePointer> | null | undefined): string[] {
  const own = pointer?.releaseId;
  return [...new Set(Object.values(pointer?.agencyReuse ?? {}))].filter(id => id !== own).sort();
}

/** What follows the slug in a timetable file's name (CIV-7775: a release holds these too; read through releaseTimetable.ts). */
export const TIMETABLE_SUFFIX = '-timetable';

/** What can follow a slug in an agency file's name (before `.json`), other than nothing (the route file). */
export const AGENCY_FILE_SUFFIXES: readonly string[] = ['-stops', '-corridors', '-sections', '-stop-edges', TIMETABLE_SUFFIX, STRETCHES_SUFFIX, ...AGENCY_DAY_SUFFIXES];

/** The agency an agencies/ folder file belongs to (`<slug>-day-weekday.json` -> `<slug>`), or null for a name that isn't `<slug><suffix>.json`. */
export function agencySlugOfFile(name: string): string | null {
  const m = /^(.+)\.json$/.exec(name);
  if (!m) return null;
  const suffix = AGENCY_FILE_SUFFIXES.filter(s => m[1].endsWith(s) && m[1].length > s.length).sort((a, b) => b.length - a.length)[0];
  return suffix ? m[1].slice(0, -suffix.length) : m[1];
}
