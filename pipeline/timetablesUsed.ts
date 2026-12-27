/**
 * CIV-7280: the exact version of every timetable a rebuild read, saved per agency in its report.json, so a later
 * comparison reads the same ones. `--feed <slug>` used to mean today's zip, and two checks of a finished dry run
 * compared it with a newer timetable (CIV-7059, CIV-7033). Only names and hashes: no timetable is stored anywhere new.
 */
import { createHash } from 'node:crypto';

export interface TimetableUsed {
  /** The archive folder: the agency's slug, or <slug>--supplemental-<n> for an extra feed. */
  feed: string;
  /** The archived zip's name in that folder; null when the zip read was not an archived one (a pinned, local or live file). */
  version: string | null;
  /** SHA-256 of the zip read; null only for a report from before CIV-7280. */
  sha256: string | null;
}
export interface TimetableReport { agencies?: { slug: string; status?: string; sourceKey?: string; timetables?: TimetableUsed[] }[] }

const sha256 = (buf: Uint8Array): string => createHash('sha256').update(buf).digest('hex');

export function timetableUsed(feed: string, archiveKey: string | null, buf: Uint8Array): TimetableUsed {
  return { feed, version: archiveKey ? archiveKey.slice(archiveKey.lastIndexOf('/') + 1).replace(/\.zip$/, '') : null, sha256: sha256(buf) };
}

/**
 * Each processed agency's timetables. A report from before CIV-7280 names the main one only (sourceKey), so its extra
 * feeds are unknown: `complete` is false.
 */
export function timetablesByAgency(report: TimetableReport | null): Map<string, { used: TimetableUsed[]; complete: boolean }> {
  const out = new Map<string, { used: TimetableUsed[]; complete: boolean }>();
  for (const { slug, status, sourceKey, timetables } of report?.agencies ?? []) {
    if (status !== 'processed') continue;
    const version = sourceKey?.startsWith(`gtfs/archive/${slug}/`) ? sourceKey.slice(sourceKey.lastIndexOf('/') + 1).replace(/\.zip$/, '') : null;
    out.set(slug, timetables ? { used: timetables, complete: true } : { used: [{ feed: slug, version, sha256: null }], complete: false });
  }
  return out;
}

/** Two records of one feed: the file's own hash decides where both have it, else its archived name. Null when neither can say. */
export function sameTimetable(a: TimetableUsed, b: TimetableUsed): boolean | null {
  if (a.sha256 && b.sha256) return a.sha256 === b.sha256;
  return a.version && b.version ? a.version === b.version : null;
}

export const ALLOW_TIMETABLE_MISMATCH = '--allow-timetable-mismatch';
/** CIV-7462: --feed-change=<feed>[,<feed>]: the feeds (TimetableUsed.feed) a branch adds, removes or switches on purpose. */
export const FEED_CHANGE = '--feed-change';
/** The feeds named by --feed-change on a command line; none when it isn't given. */
export const intendedFeeds = (argv: readonly string[]): string[] => (argv.find(a => a.startsWith(`${FEED_CHANGE}=`))?.slice(FEED_CHANGE.length + 1) ?? '').split(/[\s,]+/).filter(Boolean);
/** The report's line on them, or null when none were named. */
export const intendedNote = (intended: readonly string[] | undefined): string | null => (intended
  ? `Feeds named as changing on purpose: ${intended.join('; ')}. At their agencies, differences can come from the timetable as well as the code (CIV-7462).` : null);

/**
 * An error when any agency both sides processed was read from a different timetable; a warning when a side doesn't say.
 * In GitHub Actions, whose logs are public, the message gives counts only.
 *
 * CIV-7462: a feed named in `intended` may differ, and `intended` in the answer says what happened to each one (its name is
 * already public, in the tag). Only that feed: any other difference is still an error, at the same agency too.
 */
export function timetableCheck(before: TimetableReport | null, after: TimetableReport | null, namesToo = !process.env.GITHUB_ACTIONS, intended: readonly string[] = []): { error?: string; warning?: string; intended?: string[] } {
  const a = timetablesByAgency(before);
  const b = timetablesByAgency(after);
  const both = [...a.keys()].filter(slug => b.has(slug)).sort();
  const different: string[] = [];
  let unknown = 0;
  const said = new Map<string, string>();
  for (const slug of both) {
    const x = a.get(slug)!, y = b.get(slug)!;
    const complete = x.complete && y.complete;
    const feeds = new Set([...x.used, ...y.used].map(t => t.feed));
    const same = [...feeds].map(feed => {
      const p = x.used.find(t => t.feed === feed), q = y.used.find(t => t.feed === feed);
      const answer = p && q ? sameTimetable(p, q) : complete ? false : null;
      if (!intended.includes(feed)) return answer;
      said.set(feed, answer === null ? 'not fully recorded, so it may or may not differ' : answer ? 'the same on both sides, though the tag says it changes'
        : !p ? 'read by the change only' : !q ? 'read by the base only' : 'a different timetable on each side');
      return answer === false ? true : answer;
    });
    if (same.includes(false)) different.push(slug);
    else if (same.includes(null) || !complete) unknown += 1;
  }
  const listed = intended.length ? { intended: [...new Set(intended)].map(feed => `${feed}: ${said.get(feed) ?? 'not read by any agency both sides built'}`) } : {};
  if (different.length) {
    const names = namesToo ? `: ${different.join(', ')}` : '';
    return { ...listed, error: `The two sides read different timetables for ${different.length} of ${both.length} agencies${names}. Their differences may be the timetable, not the code (CIV-7280). If a feed changes on purpose, name it: ${FEED_CHANGE}=<feed>, or a feed_change=<feed> line in the dryrun/ tag (CIV-7462). To compare them anyway, add ${ALLOW_TIMETABLE_MISMATCH}.` };
  }
  if (!both.length || unknown) return { ...listed, warning: `Timetable versions not fully recorded for ${both.length ? `${unknown} of ${both.length}` : 'any'} agencies: a difference there may be the timetable, not the code (CIV-7280).` };
  return listed;
}
