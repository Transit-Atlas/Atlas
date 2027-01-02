/**
 * CIV-6242: an ended file is refused before it is read, so its agency keeps the last map built. Where that map is a holiday
 * or break week (CIV-6050), it would stay after the break until a new file comes: the University of Michigan at 204 weekday
 * trips instead of its usual 1,676. The refresh builds such an agency once more from the same file's last ordinary week
 * (lastOrdinaryWeek); the new map carries no holiday or break mark, so it happens once.
 */
import { isYmd } from '../shared/feedAvailability.js';
import { mayHaveNewerFile, type NewerFile } from '../shared/mayHaveNewerFile.js';
import { mondayOf } from './ordinaryService.js';
import { r2NoWrite } from './r2.js';
import { readUnusableFile } from './refreshMeta.js';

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

/** The saved file a live map was built from, read in place of a failed download. `ended`: its timetable has ended. */
export interface SavedLiveCopy { buf: Buffer; expiry: string | null; version: string | null; key: string; ended: boolean }

/**
 * CIV-6242, CIV-8073: a download that fails leaves the agency on its last map. Where that map is a holiday or break week, the
 * file it was built from (the copy the refresh archived) stands in for the download. An ended copy puts the usual week back
 * (restoresUsualWeek). One still running is built again for this week, only where all of these hold: the map names that very
 * file, its week is over and the file reads other service now, and Atlas has seen no newer file, which this build would hide.
 * Null otherwise, and where the copy can't be read: the map is kept.
 */
export async function savedLiveCopy(opts: {
  /** The live map: its `unusualWeek`, and the contents of the file it was built from (ArtifactSummary.builtFeed). */
  live: { unusualWeek?: 'holiday' | 'break' | null; builtFeed?: string | null } | null | undefined;
  agency: NewerFile & { refusedFeedSha256?: string | null; lastRawArchiveKey?: string | null; lastRefreshedAt?: string | null; copyBuiltAt?: string; lastServiceWeek?: string | null };
  todayYmd: string;
  getArchive: (key: string) => Promise<Buffer | null>;
  infoOf: (buf: Buffer) => Promise<{ feedExpiry: string | null; feedVersion: string | null }>;
  /** The file's contents, as the map names them (zipContentKey). */
  contentKeyOf: (buf: Buffer) => string | null;
  /** The service the file runs in the week the map would read now (serviceWeekRead). */
  weekKeyOf: (buf: Buffer) => Promise<string | null>;
}): Promise<SavedLiveCopy | null> {
  const { live, agency, todayYmd } = opts, key = agency.lastRawArchiveKey;
  if (!live?.unusualWeek || !key) return null;
  try {
    const buf = await opts.getArchive(key);
    if (!buf) return null;
    const { feedExpiry, feedVersion } = await opts.infoOf(buf);
    const expiry = isYmd(feedExpiry) ? feedExpiry : null, copy = { buf, expiry, version: feedVersion, key };
    if (expiry && expiry < todayYmd) return { ...copy, ended: true };
    // A failed download alone says nothing of a newer file.
    if (agency.refusedFeedSha256 || readUnusableFile(agency) || mayHaveNewerFile({ ...agency, feedCheckProblem: undefined })) return null;
    if (!live.builtFeed || live.builtFeed !== opts.contentKeyOf(buf)) return null;
    // The map shows the week it was built in.
    const built = mapBuiltAt(agency)?.slice(0, 10).replace(/-/g, '');
    if (!isYmd(built) || mondayOf(todayYmd) <= mondayOf(built)) return null;
    const week = await opts.weekKeyOf(buf);
    return week && week !== agency.lastServiceWeek?.split('+')[0] ? { ...copy, ended: false } : null;
  } catch {
    return null;
  }
}

/** The day the map on show was built: the day its schedule was added, or a later build from the saved copy. */
export const mapBuiltAt = (agency: { lastRefreshedAt?: string | null; copyBuiltAt?: string }): string | null =>
  [agency.lastRefreshedAt, agency.copyBuiltAt].filter((d): d is string => typeof d === 'string').sort().at(-1) ?? null;

type Dated = { refreshedAt: string } | null;
/**
 * A build from a saved copy adds nothing, so "This schedule was added on" keeps its date (Strategy, 2026-12-31, CIV-8073). What the refresh
 * let through goes with it: publish-data-release takes such a match only while its date is the agency's (acceptRecorded).
 */
export function keepAddedDate(agency: { lastRefreshedAt?: string | null; copyBuiltAt?: string; sameSeasonMatch?: Dated; newPeriodMatch?: Dated; calendarSwitchMatch?: Dated }, date: string | null | undefined): void {
  if (!date) return;
  if (agency.lastRefreshedAt && agency.lastRefreshedAt > date) agency.copyBuiltAt = agency.lastRefreshedAt;
  agency.lastRefreshedAt = date;
  for (const match of [agency.sameSeasonMatch, agency.newPeriodMatch, agency.calendarSwitchMatch]) if (match) match.refreshedAt = date;
}

/** Read before a map just built from a saved copy is built once more (a route shown once, CIV-7517); called after it, its schedule still keeps its date. */
export function savedCopyDate(agency: Parameters<typeof keepAddedDate>[0]): () => void {
  const { copyBuiltAt, lastRefreshedAt } = agency;
  return () => { if (copyBuiltAt) keepAddedDate(agency, lastRefreshedAt); };
}

/** The run report's line for an agency built from its saved copy; null where the release check refused that build and the map stayed. */
export function savedCopyLine(slug: string, { savedCopy, processed, summary }: { savedCopy?: { reason: string; ended: boolean; expiry: string | null }; processed?: boolean; summary: string }, lastChecked: string | null | undefined): string | null {
  if (!savedCopy || !processed) return null;
  return `${slug}: ${savedCopy.reason}; ${savedCopy.ended ? 'the saved file ended' : 'the saved file runs to'} ${savedCopy.expiry ?? 'no end date'}, last checked ${lastChecked ?? 'unknown'} (${summary})`;
}

/** The run report's lines for the agencies built again from the file their holiday or break map was made from. */
export function savedCopyReport(lines: readonly string[]): string {
  return `\n### Download failed, built from our saved copy (${lines.length})\n\nThe map was still on a holiday or break week that is over, so it was built again from the same file. Atlas has not seen the agency's file since the date shown as last checked.\n\n${[...lines].sort().map(l => `- ${l}`).join('\n')}\n`;
}
