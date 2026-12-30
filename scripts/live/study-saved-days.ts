/** CIV-7398, study branch only, never merged: for one agency (by its number), when each trip day was saved and which timetable it falls in. Reads only. */
import '../../shared/count-reads.mjs';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { liveArchiveClient } from '../../shared/liveArchive';
import { LIVE_TRIP_RECORD_PREFIX } from '../../shared/rules/live';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../../pipeline/r2.js';
import { readCsv } from './live-agency-summary.js';
import { surfaceKeyForDate, unzipTxt } from './live-gtfs-for-date.js';
import { feedForDate, readFeedCoverage } from './live-gtfs-feeds.js';
import { agencyFeedsForWindow } from './live-gtfs-for-window.js';
import { LIVE_SURFACE_PREFIX } from './live-store-surface-gtfs.js';
import { agencies, s3Store } from './live-trip-replace.js';

const n = Number(process.argv[2]), slug = agencies()[n - 1];
const saved = (await s3Store(liveArchiveClient()).list(`${LIVE_TRIP_RECORD_PREFIX}${slug}/`)).map(o => ({ date: /(\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(o.key)?.[1] ?? '', at: o.at })).filter(o => o.date).sort((a, b) => (a.date < b.date ? -1 : 1));
const today = new Date().toISOString().slice(0, 10);
const dates: string[] = [];
for (let t = Date.parse(`${saved[0].date}T12:00:00Z`); t < Date.parse(`${today}T00:00:00Z`); t += 86_400_000) dates.push(new Date(t).toISOString().slice(0, 10));
const startOf = new Map<string, string>();
if (slug === 'ttc') {
  const keys = (await r2ListArchiveObjects(LIVE_SURFACE_PREFIX)).map(o => o.key);
  for (const d of dates) startOf.set(d, basename(surfaceKeyForDate(keys, d) ?? 'none', '.zip'));
} else {
  const load = async (key: string) => { const dir = mkdtempSync(join(tmpdir(), 'f-')); await unzipTxt((await r2GetArchiveBuffer(key))!, dir); return readFeedCoverage(dir, p => readCsv(readFileSync(p, 'utf8'))); };
  const { feeds, uncovered } = await agencyFeedsForWindow((await r2ListArchiveObjects(`gtfs/archive/${slug}/`)).map(o => ({ key: o.key, lastModified: o.lastModified ?? null })), dates, load);
  for (const d of dates) startOf.set(d, feedForDate(feeds, d)?.start ?? 'none');
  if (uncovered.length) console.log(`agency ${n}: ${uncovered.length} days with no timetable`);
}
for (const s of saved) console.log(`agency ${n} day ${s.date} saved ${new Date(s.at).toISOString().slice(0, 16)} timetable from ${startOf.get(s.date)}`);
