/**
 * CIV-5463 part B study: how big are a recorder feed's snapshots at night against midday? Sets the "empty snapshot"
 * size (EMPTY_SNAPSHOT_MAX_BYTES in recorderSilent.ts) from data. Read-only R2 listing, sizes only, no object read.
 *
 *   npx tsx scripts/ops/recorderSizeHistogram.ts <slug> [<slug> ...]
 *
 * Needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY (read-only keys). Prints counts only, 50-byte buckets, for
 * snapshots stamped 2:00-4:00 and 11:00-13:00 local over the last 3 local days. Feeds are labelled by position
 * ("feed 1"), never by name: the repo is public.
 */
import { pathToFileURL } from 'node:url';
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { getR2Client } from '../../pipeline/r2.ts';
import { LIVE_V2_BUCKET, keySec } from '../../shared/liveArchiveDay.ts';
import { localDate, localHour } from '../../shared/liveAgencyConfig.ts';
import { LIVE_V2_PREFIX } from '../../shared/liveSlots.ts';
import { daysAfter } from '../../shared/routeMetrics.ts';
import { loadLiveAgencyConfig } from '../live/live-agency-config.ts';

export const BUCKET_BYTES = 50;
const DAYS = 3;

/** Counts per 50-byte bucket, as "lo-hi: n" lines, lowest first. */
export function histogramLines(sizes: readonly number[]): string[] {
  const counts = new Map<number, number>();
  for (const s of sizes) counts.set(Math.floor(s / BUCKET_BYTES), (counts.get(Math.floor(s / BUCKET_BYTES)) ?? 0) + 1);
  return [...counts].sort((a, b) => a[0] - b[0]).map(([b, n]) => `  ${b * BUCKET_BYTES}-${b * BUCKET_BYTES + BUCKET_BYTES - 1} B: ${n}`);
}

async function main(): Promise<void> {
  const slugs = process.argv.slice(2);
  if (!slugs.length) throw new Error('Usage: recorderSizeHistogram.ts <slug> [<slug> ...]');
  const s3 = getR2Client();
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [i, slug] of slugs.entries()) {
    const tz = loadLiveAgencyConfig(slug).timeZone;
    const today = localDate(nowSec * 1000, tz);
    const localDays = new Set(Array.from({ length: DAYS }, (_, n) => daysAfter(today, -(n + 1))));
    const night: number[] = [], midday: number[] = [];
    // UTC folders covering those local days: the day before the first through the day after the last.
    for (let n = -(DAYS + 1); n <= 0; n++) {
      const prefix = `${LIVE_V2_PREFIX}/${slug}/${daysAfter(today, n)}/`;
      let token: string | undefined;
      do {
        const r = await s3.send(new ListObjectsV2Command({ Bucket: LIVE_V2_BUCKET, Prefix: prefix, ContinuationToken: token }));
        for (const o of r.Contents ?? []) {
          const sec = keySec(o.Key!);
          if (!Number.isFinite(sec) || !localDays.has(localDate(sec * 1000, tz))) continue;
          const h = localHour(sec * 1000, tz);
          if (h >= 2 && h < 4) night.push(o.Size ?? 0);
          else if (h >= 11 && h < 13) midday.push(o.Size ?? 0);
        }
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
    }
    console.log(`feed ${i + 1}: ${night.length} snapshots 2:00-4:00 local, ${midday.length} snapshots 11:00-13:00 local`);
    console.log(' 2:00-4:00 local');
    console.log(histogramLines(night).join('\n') || '  none');
    console.log(' 11:00-13:00 local');
    console.log(histogramLines(midday).join('\n') || '  none');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
