/**
 * Prepare a NORTA History backfill from Ride New Orleans' WordPress media
 * archive. This is intentionally dry-run only: it never writes to R2.
 *
 * Run: npx tsx pipeline/backfill-norta-history.ts [start-year] [end-year]
 */
import { parseYearArgs, runYearlyDryRun, writeDryRunReport } from './historyBackfillDryRun.js';

const MEDIA_API = 'https://rideneworleans.org/wp-json/wp/v2/media?search=GTFS&per_page=100';
const SLUG = 'norta';

interface ArchiveFeed { year: number; dateKey: string; url: string }

function parseMediaFeeds(media: Array<{ source_url?: string }>, startYear: number, endYear: number): ArchiveFeed[] {
  const byYear = new Map<number, ArchiveFeed>();
  for (const item of media) {
    const url = item.source_url ?? '';
    const match = url.match(/GTFS(?:-RTA-|_RTA_)(\d{4})(\d{4})?\.zip$/i);
    if (!match) continue;
    const year = Number(match[1]);
    if (year < startYear || year > endYear) continue;
    const dateKey = `${match[1]}${match[2] ?? '0000'}`;
    const existing = byYear.get(year);
    if (!existing || dateKey > existing.dateKey) byYear.set(year, { year, dateKey, url });
  }
  return [...byYear.values()].sort((a, b) => a.year - b.year);
}

async function main() {
  const { startYear, endYear } = parseYearArgs(process.argv.slice(2), 'Usage: npx tsx pipeline/backfill-norta-history.ts [start-year] [end-year]');

  const mediaResponse = await fetch(MEDIA_API);
  if (!mediaResponse.ok) throw new Error(`RIDE media API failed: ${mediaResponse.status}`);
  const media = await mediaResponse.json() as Array<{ source_url?: string }>;
  const feeds = parseMediaFeeds(media, startYear, endYear);
  console.log(`Dry run: ${feeds.length} NORTA archive feeds selected for ${startYear}–${endYear}.`);

  // CIV-5023: the shared per-year loop; a snapshot with no feed_info end date or version is named from the file's date.
  const run = await runYearlyDryRun(SLUG, feeds.map(feed => ({ year: feed.year, url: feed.url, fallbackPeriodKey: feed.dateKey })));
  await writeDryRunReport(SLUG, { startYear, endYear, source: MEDIA_API, selectedFeeds: feeds }, run);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
