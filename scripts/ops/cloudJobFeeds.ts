/** CIV-6880: the feed= lines of a cloud job's tag message (scripts/ops/cloud-job-feeds.ts). */
import { sameTimetable, timetablesByAgency, type TimetableReport } from '../../pipeline/timetablesUsed.js';

export interface FeedRequest { slug: string; name: string | null }

export function feedRequests(message: string): FeedRequest[] {
  return message.split('\n').filter(l => l.startsWith('feed=')).map(line => {
    const m = /^feed=([a-z0-9-]+)(?:@([A-Za-z0-9_-]+))?$/.exec(line);
    if (!m) throw new Error(`Not a feed (<slug> or <slug>@<archived name>): ${line.slice(5)}`);
    return { slug: m[1], name: m[2] ?? null };
  });
}

/** One zip to read: its folder under gtfs/archive/, its archived name (null: the one a rebuild reads today), and the hash it must have. */
export interface FeedToRead { feed: string; name: string | null; sha256: string | null; fromRun: boolean }

const mainSlug = (feed: string) => feed.replace(/--supplemental-\d+$/, '');

/**
 * CIV-7280: with a dry run asked for too, a feed is the version that run read, its extra feeds included, and another
 * version stops the job. Reports: one per side of each run. The logs are public, so an error gives counts, not names.
 */
export function feedsToRead(requests: readonly FeedRequest[], reports: readonly TimetableReport[]): FeedToRead[] {
  if (!reports.length) return requests.map(r => ({ feed: r.slug, name: r.name, sha256: null, fromRun: false }));
  const sides = reports.map(timetablesByAgency);
  const out = new Map<string, FeedToRead>();
  const wrong = { version: 0, unrecorded: 0, unarchived: 0, sides: 0 };
  for (const { slug, name } of requests) {
    const recorded = sides.flatMap(side => side.get(mainSlug(slug)) ?? []);
    const wanted = new Set([slug, ...(name ? [] : recorded.flatMap(r => r.used.map(t => t.feed)).filter(f => slug === mainSlug(slug) || f === slug))]);
    for (const feed of wanted) {
      const used = recorded.flatMap(r => r.used.filter(t => t.feed === feed));
      if (!used.length) {
        // A run from before the versions were saved can't confirm an extra feed: a named version is taken as asked.
        if (name && recorded.length && recorded.every(r => !r.complete)) out.set(feed, { feed, name, sha256: null, fromRun: false });
        else wrong.unrecorded += 1;
      } else if (used.some(t => sameTimetable(used[0], t) === false)) wrong.sides += 1;
      else if (!used[0].version) wrong.unarchived += 1;
      else if (name && name !== used[0].version) wrong.version += 1;
      else out.set(feed, { feed, name: used[0].version, sha256: used.find(t => t.sha256)?.sha256 ?? null, fromRun: true });
    }
  }
  const problems = [
    wrong.version && `${wrong.version} named with another version than the dry run read (leave out @<version> to get the run's own)`,
    wrong.unrecorded && `${wrong.unrecorded} not in the dry run's record (an older run doesn't save its extra feeds: name their version)`,
    wrong.unarchived && `${wrong.unarchived} read from a file that isn't in the archive, so it can't be read again`,
    wrong.sides && `${wrong.sides} read in different versions by the dry runs or sides asked for`,
  ].filter(Boolean);
  if (problems.length) throw new Error(`Feeds that don't match the dry run: ${problems.join('; ')}`);
  return [...out.values()];
}

/** The report of each side of each dry run in the message, as cloud-job-dry-run.sh saved it; a run with none stops the job when it asks for feeds too. */
export function dryRunReports(message: string, exists: (path: string) => boolean): string[] {
  if (!feedRequests(message).length) return [];
  return [...message.matchAll(/^dry-run=(\d+)(?:@days)?$/gm)].flatMap(([, id]) => {
    const found = ['base', 'change', 'weekly'].map(side => `tmp/dry-run/${id}/report-${side}/derived-reprocess/report.json`).filter(exists);
    if (!found.length) throw new Error(`Dry run ${id} has no report, so the versions of its timetables aren't known`);
    return found;
  });
}
