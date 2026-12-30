/**
 * CIV-7775: an agency's timetable, from the release that serves its routes.
 *
 * A release held its own copy of every agency file but the timetable, so whatever paired the two took the shared
 * `atlas/<slug>-timetable.json`. The refresh replaces that one before the map is built, so after an update that failed, or a
 * rollback, last week's routes were read with this week's trips. Every reader of a release takes the timetable from here
 * (guard: releaseTimetables-7775 in scripts/__tests__).
 */
import { agencyFileKey, agencyHolder, TIMETABLE_SUFFIX, type AgencyFilePointer } from './agencyReuse';

/** What a release's pointer and manifest say in `agencyTimetables` when it holds its agencies' timetables. */
export const RELEASE_TIMETABLES_VERSION = 1;

/** The shared copy: the newest timetable processed, whichever release is live. */
export const sharedTimetableKey = (slug: string): string => `atlas/${slug}${TIMETABLE_SUFFIX}.json`;

export interface TimetablePointer extends AgencyFilePointer {
  agencyTimetables?: number;
  /** The staged run a rebuild's release was made from; kept as long as the release is. */
  sourcePrefix?: string;
}

/**
 * The timetable text, or null when the agency has none. A release made before CIV-7775 has no such files, nor may the older
 * release an agency is taken from: the shared copy stands in for those, and `onShared` is told, so the log can say so.
 * One a rebuild made is first looked for in its own run's folder.
 */
export async function readReleaseTimetable(
  pointer: TimetablePointer,
  slug: string,
  get: (key: string) => Promise<string | null>,
  onShared: (slug: string) => void,
): Promise<string | null> {
  const own = await get(agencyFileKey(pointer, slug, TIMETABLE_SUFFIX));
  if (own != null || (pointer.agencyTimetables && agencyHolder(pointer, slug, TIMETABLE_SUFFIX) === pointer.releaseId)) return own;
  // The run a rebuild was made from has the timetable its routes came from.
  if (pointer.sourcePrefix && agencyHolder(pointer, slug, TIMETABLE_SUFFIX) === pointer.releaseId) {
    const staged = await get(`${pointer.sourcePrefix}/${slug}${TIMETABLE_SUFFIX}.json`);
    if (staged != null) return staged;
  }
  const shared = await get(sharedTimetableKey(slug));
  if (shared != null) onShared(slug);
  return shared;
}

/** The log line for the agencies read from the shared copy. */
export const sharedTimetableLine = (releaseId: string, slugs: readonly string[]): string =>
  `Timetables: ${releaseId} has none of its own for ${slugs.length} agencies, so the shared ones were read, which can be from another week: ${slugs.length > 20 ? `${[...slugs].sort().slice(0, 20).join(', ')} and ${slugs.length - 20} more` : [...slugs].sort().join(', ')}.`;
