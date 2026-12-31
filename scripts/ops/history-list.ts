/**
 * CIV-7839: the daily deploy's own job makes shared/data/history-agencies.json from the published History file, read from storage with
 * keys that can only read, and hands it to the site builds. Apart from build-history-agency-list.ts, which the builds run: they get
 * no keys, and Vercel's has no pipeline folder. One read.
 *   npx tsx scripts/ops/history-list.ts
 */
import { r2Get } from '../../pipeline/r2';
import { buildHistoryAgencyList } from '../../shared/historyEligibility';
import { publishedHistoryOptions, writeHistoryAgencyList } from '../build/build-history-agency-list';
import { ranDirectly } from '../lib/ranDirectly';

export async function writePublishedHistoryList(get: (key: string) => Promise<string | null>): Promise<number> {
  const text = await get('atlas/history-config.json');
  if (text === null) throw new Error("history-config.json isn't in storage");
  const rows = JSON.parse(text), options = publishedHistoryOptions(rows);
  if (buildHistoryAgencyList(rows, options).slugs.length === 0) throw new Error('The published History file names no agency');
  return writeHistoryAgencyList(rows, options);
}

if (ranDirectly(import.meta.url)) console.log(`History list: ${await writePublishedHistoryList(r2Get)} agencies`);
