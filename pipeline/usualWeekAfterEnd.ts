/**
 * CIV-6242: an ended file is refused before it is read, so its agency keeps the last map built. Where that map is a holiday
 * or break week (CIV-6050), it would stay after the break until a new file comes: the University of Michigan at 204 weekday
 * trips instead of its usual 1,676. The refresh builds such an agency once more from the same file's last ordinary week
 * (lastOrdinaryWeek); the new map carries no holiday or break mark, so it happens once.
 */
import { mondayOf } from './ordinaryService.js';
import { r2NoWrite } from './r2.js';

export function restoresUsualWeek(opts: {
  /** The live map's `unusualWeek`. */
  liveUnusual: 'holiday' | 'break' | null | undefined;
  /** The end of each of the agency's files, all of them past. */
  ends: ReadonlyArray<string | null>;
  todayYmd: string;
  /** Whether the main file downloaded is the one the live map was built from. */
  sameFile: boolean;
}): boolean {
  const last = opts.ends.filter((end): end is string => !!end && /^\d{8}$/.test(end)).sort().at(-1);
  // Until the week it ended in is over, the holiday or break week is still the right one to show.
  return !!opts.liveUnusual && opts.sameFile && !!last && mondayOf(opts.todayYmd) > mondayOf(last);
}

/** Whether a no-write run was asked to rehearse this agency's download failing (refresh-feeds.yml's fail_downloads). Never in a write run. */
export function rehearsesFailedDownload(slug: string): boolean {
  return r2NoWrite() && (process.env.ATLAS_REHEARSE_FAILED_DOWNLOADS ?? '').split(/\s+/).includes(slug);
}

/** The agencies that kept their map this run and whose map is a holiday or break week, each with why it was kept, by slug. */
export async function keptOnUnusualWeek(
  kept: ReadonlyArray<{ slug: string; why: string }>,
  getLive: (slug: string) => Promise<{ unusualWeek?: 'holiday' | 'break' } | null>,
): Promise<string[]> {
  const lines: string[] = [];
  for (const { slug, why } of [...kept].sort((a, b) => a.slug.localeCompare(b.slug))) {
    try {
      const week = (await getLive(slug))?.unusualWeek;
      if (week) lines.push(`${slug} (${week} week): ${why}`);
    } catch {
      lines.push(`${slug} (its live map couldn't be read): ${why}`);
    }
  }
  return lines;
}

/**
 * CIV-6242: a download that fails leaves the agency on its last map. Where that map is a holiday or break week and its
 * own file (the copy the refresh archived when it built it) has ended, that copy stands in for the download, so the
 * usual week is put back all the same (restoresUsualWeek). Null where the live map is an ordinary week, the copy can't be
 * read, or it has not ended.
 */
export async function endedLiveCopy(opts: {
  liveUnusual: 'holiday' | 'break' | null | undefined;
  lastRawArchiveKey: string | null | undefined;
  todayYmd: string;
  getArchive: (key: string) => Promise<Buffer | null>;
  expiryOf: (buf: Buffer) => Promise<string | null>;
}): Promise<{ buf: Buffer; expiry: string; key: string } | null> {
  if (!opts.liveUnusual || !opts.lastRawArchiveKey) return null;
  const buf = await opts.getArchive(opts.lastRawArchiveKey).catch(() => null);
  if (!buf) return null;
  const expiry = await opts.expiryOf(buf).catch(() => null);
  if (!expiry || !/^\d{8}$/.test(expiry) || expiry >= opts.todayYmd) return null;
  return { buf, expiry, key: opts.lastRawArchiveKey };
}
