/**
 * CIV-7839: reads the three stored files the daily health check needs, with keys that can only read, into one local file:
 *   npx tsx scripts/ops/health-data.ts <file>
 * A read that fails is written down as a problem and never ends the run, so the rest of the health check still happens. Three reads and one listing a day.
 */
import { writeFileSync } from 'node:fs';
import { r2Get, r2ListObjects } from '../../pipeline/r2';
import { buildHistoryAgencyList } from '../../shared/historyEligibility';
import { RELEASE_HISTORY_KEY } from '../../shared/releaseHistory';
import { RELEASE_POINTER_KEY } from '../../shared/rules/paths';
import { publishedHistoryOptions } from '../build/build-history-agency-list';
import { ranDirectly } from '../lib/ranDirectly';

export interface StoredFile { text?: string; problem?: string }
export interface HealthData { release: StoredFile; /** When the live release's record was last written, so when it went live. */ releasePublishedAt?: string; history: StoredFile; /** Made from history-config.json, which is several MB. */ historyAgencies: StoredFile }

export async function readHealthData(get: (key: string) => Promise<string | null>, writtenAt: (key: string) => Promise<string | undefined>): Promise<HealthData> {
  const read = async (key: string, made: (text: string) => string = text => text): Promise<StoredFile> => {
    try {
      const text = await get(key);
      return text === null ? { problem: `${key} isn't there` } : { text: made(text) };
    } catch (error) {
      return { problem: error instanceof Error ? error.message : String(error) };
    }
  };
  const list = (text: string) => { const rows = JSON.parse(text); return JSON.stringify(buildHistoryAgencyList(rows, publishedHistoryOptions(rows))); };
  const [releasePublishedAt, release, history, historyAgencies] = await Promise.all([writtenAt(RELEASE_POINTER_KEY).catch(() => undefined), read(RELEASE_POINTER_KEY), read(RELEASE_HISTORY_KEY), read('atlas/history-config.json', list)]);
  return { release, releasePublishedAt, history, historyAgencies };
}

if (ranDirectly(import.meta.url)) {
  const writtenAt = async (key: string) => (await r2ListObjects(key)).find(o => o.key === key)?.lastModified?.toISOString();
  writeFileSync(process.argv[2]!, JSON.stringify(await readHealthData(r2Get, writtenAt)));
}
