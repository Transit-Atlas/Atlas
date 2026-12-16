/**
 * #2414: refresh's source choice, with the copy kept of a set-aside timetable behind it. When an agency's server refuses
 * the download once that timetable has started, the copy kept the day it was first seen (tryArchiveHeldFeed) is used.
 * Never before its start date, and never when every source answered: an agency may have withdrawn the timetable.
 */
import { isYmd } from '../../shared/feedAvailability.js';
import { peekFeedDates } from '../feedDates.js';
import { peekFeedInfo, pickFeedSource, type PickedFeedSource } from '../feedPeek.js';
import type { FeedCandidate } from '../feedSourceCandidates.js';
import { feedZipProblem } from '../feedZipCheck.js';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../r2.js';
import { isFeedExpired } from '../refreshMeta.js';

/** A set-aside timetable is among the last few files archived; older ones are never read. */
const NEWEST_COPIES_READ = 5;

export interface HeldCopyDeps {
  listArchive: (prefix: string) => Promise<Array<{ key: string; lastModified?: Date | null }>>;
  getArchive: (key: string) => Promise<Buffer | null>;
}
const r2Deps: HeldCopyDeps = { listArchive: r2ListArchiveObjects, getArchive: r2GetArchiveBuffer };

export async function pickFeedOrHeldCopy(
  agency: { slug: string; feedUrl: string | null; heldFeedStart?: string | null; excludeRouteShortNames?: string[] },
  candidates: FeedCandidate[],
  opts: { download: (url: string) => Promise<Buffer>; expiryToday: string; log: (msg: string) => void },
  deps: HeldCopyDeps = r2Deps,
): Promise<PickedFeedSource> {
  const picked = await pickFeedSource(candidates, opts);
  const start = agency.heldFeedStart;
  if (!picked.firstCandidateError || !isYmd(start) || start > opts.expiryToday) return picked;
  const startOf = async (buf: Buffer) => (await peekFeedDates(buf, agency.excludeRouteShortNames)).feedStart;
  try {
    // A backup source that already serves the new timetable, or a later one, is as good as the copy.
    if (picked.buf && ((await startOf(picked.buf)) ?? '') >= start) return picked;
    const newest = (await deps.listArchive(`gtfs/archive/${agency.slug}/`))
      .filter(obj => obj.key.endsWith('.zip'))
      .sort((a, b) => (b.lastModified?.getTime() ?? 0) - (a.lastModified?.getTime() ?? 0))
      .slice(0, NEWEST_COPIES_READ);
    for (const { key } of newest) {
      const buf = await deps.getArchive(key);
      if (!buf || await feedZipProblem(buf) || await startOf(buf) !== start) continue;
      const { feedExpiry, feedVersion } = await peekFeedInfo(buf);
      if (isFeedExpired(feedExpiry, opts.expiryToday)) continue;
      opts.log(`\n  [warn] download refused (${picked.firstCandidateError.message}); using the copy kept of the timetable that started ${start} (${key})\n`);
      return { ...picked, buf, peekedExpiry: feedExpiry, peekedVersion: feedVersion, selectedCandidate: { kind: 'kept-copy', url: agency.feedUrl ?? key } };
    }
    opts.log(`\n  [warn] no copy was kept of the timetable that started ${start}\n`);
  } catch (error) {
    opts.log(`\n  [warn] could not read the copy kept of the timetable that started ${start} (${error instanceof Error ? error.message : String(error)})\n`);
  }
  return picked;
}

/** The run report's lines for the agencies read from a kept copy. */
export function keptCopyReport(lines: readonly string[]): string {
  return `\n### Used the copy Atlas kept (${lines.length})\n\nThe agency refused the download after its new timetable had started, so the copy kept when it was first seen was used.\n\n${[...lines].sort().map(l => `- ${l}`).join('\n')}\n`;
}
