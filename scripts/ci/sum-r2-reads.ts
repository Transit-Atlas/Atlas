/**
 * CIV-6370: sums the R2 reads every Live fetch of a run wrote to LIVE_R2_READS_LOG (scripts/live/live-fetch-archive.ts) and
 * prints one line of counts (public repository, #1811: no agency, route or figure).
 *   npx tsx scripts/ci/sum-r2-reads.ts <log>
 */
import { existsSync, readFileSync } from 'node:fs';
import { addArchiveGets, archiveGetsText, noArchiveGets, type ArchiveDayGets } from '../../shared/liveArchiveDay';

export function sumR2Reads(text: string): { gets: ArchiveDayGets; fetches: number } {
  const gets = noArchiveGets();
  let fetches = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    addArchiveGets(gets, { ...noArchiveGets(), ...(JSON.parse(line) as Partial<ArchiveDayGets>) });
    fetches++;
  }
  return { gets, fetches };
}

if (process.argv[1]?.endsWith('sum-r2-reads.ts')) {
  const file = process.argv[2];
  const { gets, fetches } = sumR2Reads(file && existsSync(file) ? readFileSync(file, 'utf8') : '');
  console.log(`Live recordings, R2 reads over ${fetches} fetches: ${archiveGetsText(gets)}`);
}
