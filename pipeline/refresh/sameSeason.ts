/** The refresh's archive lookup and same-season-last-year check (CIV-4131, split out of refresh.ts). */
import { serviceAnchor } from '../serviceDays.js';
import '../loadEnv.js';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../r2.js';
import { processAgencyFeeds } from '../agencyFeeds.js';
import { newestArchivedZipStem } from '../archiveSelection.js';
import { peekFeedDates } from '../feedDates.js';
import { sameSeasonMatch, summarizeArtifact, type ArtifactSummary, type SameSeasonSource } from '../releaseDiff.js';
import { coversDate, sameDateLastYear, sameSeasonCandidates } from '../sameSeasonFeed.js';
import { readRefreshLive } from './state.js';
import type { AgencyEntry } from './types.js';

/** #1423: the newest archived zip's stem for an agency with no recorded key; null when the archive is empty or unreadable. */
export async function newestArchivedRawKey(agency: AgencyEntry, todayYmd: string): Promise<string | null> {
  try {
    return newestArchivedZipStem(await r2ListArchiveObjects(`gtfs/archive/${agency.slug}/`), agency, todayYmd);
  } catch {
    return null;
  }
}

/**
 * CIV-2335: read the agency's archived feed from the same date last year and compare it with the new
 * output (sameSeasonMatch). Returns the feed it matched, or null (no live output, no archived zip for
 * that date, or no match). Read-only; any failure leaves the hold as it was.
 */
export async function sameSeasonCheck(agency: AgencyEntry, next: ArtifactSummary, writeLog: (msg: string) => void): Promise<SameSeasonSource | null> {
  try {
    const live = await readRefreshLive(agency.slug);
    if (!live) return null;
    const target = sameDateLastYear(serviceAnchor());
    const keys = sameSeasonCandidates(agency.slug, await r2ListArchiveObjects(`gtfs/archive/${agency.slug}/`), target);
    // Of the zips in force that day, the latest issued (latest first service date): a fall timetable
    // and the winter one that replaced it can both list the date.
    let best: { key: string; buf: Buffer; start: string } | null = null;
    for (const key of keys) {
      const buf = await r2GetArchiveBuffer(key);
      if (!buf) continue;
      const dates = await peekFeedDates(buf, agency.excludeRouteShortNames);
      if (coversDate(dates, target) && (!best || dates.feedStart! > best.start)) best = { key, buf, start: dates.feedStart! };
    }
    if (best) {
      const { key, buf } = best;
      // The main feed alone, read at last year's date: supplemental zips are not archived by date.
      const old = await processAgencyFeeds(buf, [], { ...agency, supplementalFeedUrls: [] }, { serviceAnchor: target, force: false });
      const match = sameSeasonMatch(live, summarizeArtifact(old.geojson, old.stopsJson, agency.slug), next);
      writeLog(`\n  [info] same season last year (${key}, read at ${target}): ${match.matched
        ? `all ${match.checked} shifted cells match`
        : `${match.unmatched.length} of ${match.checked} shifted cells differ (${match.unmatched.slice(0, 3).join('; ')}${match.unmatched.length > 3 ? '; ...' : ''})`}\n  `);
      return match.matched ? { feed: key, readAt: target } : null;
    }
    writeLog(`\n  [info] same season last year: no archived feed covers ${target}\n  `);
  } catch (err) {
    writeLog(`\n  [warn] same season last year: check failed (${err instanceof Error ? err.message : err})\n  `);
  }
  return null;
}
