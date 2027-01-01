/**
 * CIV-1223: the daily check for feeds about to run out. Peeks every agency whose recorded schedule (main or
 * supplemental) ends within --days (default 7), plus every rolling feed (nextServiceDatesFeedUrls), and prints the
 * slugs whose new zip ends later than the recorded date, or has changed where that date was a placeholder (CIV-8109). Downloads feeds only: never writes to R2, never dispatches.
 * The daily workflow (.github/workflows/daily-feed-check.yml) passes the slugs to refresh-feeds.yml.
 *
 *   npx tsx scripts/audit/check-expiring-feeds.ts [--index public/data/index.json] [--pending-index <file>]
 *     [--days 7] [--today YYYYMMDD] [--github-output <file>]
 */
import { FEED_EXPIRING_DAYS } from '../../shared/rules/limits';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { todayUtcYmd } from '../../shared/feedAvailability';
import { checkCandidate, expiringFeedCandidates, type ExpiryCheckAgency } from '../../pipeline/feedExpiryCheck';
import { feedCheckPaused } from '../../pipeline/feedCheckHoliday';
import { downloadFeed } from '../../pipeline/feedPeek';
import { pipelineRunDateYmd } from '../../pipeline/pipelineTimeZone';
import { runWithConcurrency } from '../../pipeline/utils';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const readAgencies = (path: string): ExpiryCheckAgency[] => (JSON.parse(readFileSync(path, 'utf8')) as { agencies: ExpiryCheckAgency[] }).agencies;

async function main() {
  const out = arg('github-output');
  const torontoToday = arg('today') ?? pipelineRunDateYmd();
  if (feedCheckPaused(torontoToday)) {
    console.error(`${torontoToday}: the daily feed check starts nothing today, resuming agencies included (CIV-7359)`);
    console.log('');
    if (out) appendFileSync(out, 'slugs=\npaused=true\n');
    return;
  }
  const days = Number(arg('days') ?? FEED_EXPIRING_DAYS);
  const agencies = readAgencies(arg('index') ?? 'public/data/index.json');
  const pendingPath = arg('pending-index');
  const pending = pendingPath && existsSync(pendingPath) ? readAgencies(pendingPath) : undefined;
  const candidates = expiringFeedCandidates(agencies, { todayYmd: arg('today') ?? todayUtcYmd(), days, pending });
  console.error(`Peeking ${candidates.length} agencies ending within ${days} days, or rolling`);
  const results = await runWithConcurrency(candidates.map(c => () => checkCandidate(c, downloadFeed)), 4);
  for (const r of results) {
    const feeds = r.feeds.map(f => `${f.kind} ${f.recorded ?? '-'} -> ${f.peeked ?? (f.error ? `error: ${f.error}` : '-')}${f.changedTo ? ` (a changed zip, service to ${f.changedTo})` : ''}`).join(', ');
    console.error(`  ${r.newer ? 'REFRESH' : 'skip   '} ${r.slug.padEnd(22)} ${r.reason} | ${feeds}${r.refusedAgain ? ' (same zips the release gate refused)' : ''}`);
  }
  const slugs = results.filter(r => r.newer).map(r => r.slug).sort();
  console.error(slugs.length ? `Newer feeds: ${slugs.join(' ')}` : 'No feed is newer: nothing to refresh');
  console.log(slugs.join(' '));
  if (out) appendFileSync(out, `slugs=${slugs.join(' ')}\n`);
}

main().catch(e => { console.error(e); process.exit(1); });
