/**
 * Prepare an MBTA History backfill from the official archived-feed index.
 *
 * This command is deliberately dry-run only. It processes one official feed
 * per year locally and writes a report under tmp/history-dry-run/; it never
 * writes archives, snapshots, or current artifacts to R2.
 *
 * Run: npx tsx pipeline/backfill-mbta-history.ts [start-year] [end-year]
 */
import { parseYearArgs, runYearlyDryRun, writeDryRunReport } from './historyBackfillDryRun.js';
import { HISTORY_EVERY_SCHEDULE_CHANGE } from '../shared/historyScheduleChanges.js';

/** The date (MMDD, September 0) a year's pick sits closest to: MBTA's fall schedule (CIV-3743: a date, not a frequency). */
const FALL_SCHEDULE_MMDD = HISTORY_EVERY_SCHEDULE_CHANGE.mbta.anchorMmdd;

const ARCHIVE_INDEX = 'https://cdn.mbta.com/archive/archived_feeds.txt';
const SLUG = 'mbta';
// These later archive entries are more usable than the first September/October
// entries for their years: the 2010 September feed has no route features, and
// the late-2015 feed has a fuller schedule while still ending in 2015.
const ARCHIVE_OVERRIDES: Record<number, string> = {
  2010: '20101231',
  2015: '20151127',
};

interface ArchiveFeed {
  startDate: string;
  endDate: string;
  version: string;
  url: string;
}

function parseArchiveIndex(text: string): ArchiveFeed[] {
  return text.trim().split(/\r?\n/).slice(1).flatMap(line => {
    const fields = line.match(/(?:"([^"]*)"|([^,]*))(?:,|$)/g)?.map(field => field.replace(/,$/, '').replace(/^"|"$/g, '')) ?? [];
    if (fields.length < 4 || !/^\d{8}$/.test(fields[0])) return [];
    return [{ startDate: fields[0], endDate: fields[1], version: fields[2], url: fields[3] }];
  });
}

function pickOnePerYear(feeds: ArchiveFeed[], startYear: number, endYear: number): ArchiveFeed[] {
  const byYear = new Map<number, ArchiveFeed>();
  for (const feed of feeds) {
    const year = Number(feed.startDate.slice(0, 4));
    if (year < startYear || year > endYear) continue;
    if (ARCHIVE_OVERRIDES[year] && feed.startDate !== String(ARCHIVE_OVERRIDES[year])) continue;
    const existing = byYear.get(year);
    if (!existing || Math.abs(Number(feed.startDate.slice(4)) - FALL_SCHEDULE_MMDD) < Math.abs(Number(existing.startDate.slice(4)) - FALL_SCHEDULE_MMDD)) {
      byYear.set(year, feed);
    }
  }
  return [...byYear.entries()].sort(([a], [b]) => a - b).map(([, feed]) => feed);
}

async function main() {
  const { startYear, endYear } = parseYearArgs(process.argv.slice(2), 'Usage: npx tsx pipeline/backfill-mbta-history.ts [start-year] [end-year]');

  const indexResponse = await fetch(ARCHIVE_INDEX);
  if (!indexResponse.ok) throw new Error(`MBTA archive index failed: ${indexResponse.status}`);
  const feeds = pickOnePerYear(parseArchiveIndex(await indexResponse.text()), startYear, endYear);
  console.log(`Dry run: ${feeds.length} MBTA archive feeds selected for ${startYear}–${endYear}.`);

  // CIV-5023: the shared per-year loop; a snapshot with no feed_info end date or version is named from the archive's end date.
  const run = await runYearlyDryRun(SLUG, feeds.map(feed => ({ year: Number(feed.startDate.slice(0, 4)), url: feed.url, fallbackPeriodKey: feed.endDate })));
  await writeDryRunReport(SLUG, { startYear, endYear, source: ARCHIVE_INDEX }, run);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
