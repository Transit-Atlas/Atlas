import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { peekFeedDates } from '../archiveSelection';
import { zipCsvRows } from '../zipRows';
import { calendarWithTrips, latestAdvertisedServiceDate } from '../feedFreshness';

// CIV-4870: restore-active-feeds read an archive's service end and feed_version with its own copy of the archive reader.
// It now calls peekFeedDates; this is the copy it had (2026-12-09), checked equal on every fixture feed, top level and
// inside a folder, so the restore keeps picking the same archive.
async function oldReadFeedInfo(body: Buffer): Promise<{ expiry: string | null; version: string | null }> {
  try {
    const zip = await JSZip.loadAsync(body);
    const rows = (name: string) => zipCsvRows(zip, name);
    const feedInfo = (await rows('feed_info.txt'))[0] ?? {};
    const { calendar, calendarDates } = calendarWithTrips(await rows('calendar.txt'), await rows('calendar_dates.txt'), (await rows('trips.txt')).map(t => t.service_id));
    return {
      expiry: latestAdvertisedServiceDate({ feedInfoEnd: feedInfo.feed_end_date, calendarEnds: calendar.map(row => row.end_date), calendarDates }),
      version: feedInfo.feed_version || null,
    };
  } catch {
    return { expiry: null, version: null };
  }
}

const root = resolve(__dirname, 'fixtures');
const feeds = readdirSync(root).filter(d => statSync(resolve(root, d)).isDirectory() && readdirSync(resolve(root, d)).some(f => f.endsWith('.txt')));

async function zipOf(dir: string, folder = ''): Promise<Buffer> {
  const zip = new JSZip();
  for (const file of readdirSync(dir)) if (file.endsWith('.txt')) zip.file(`${folder}${file}`, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('restore reads an archive the way every archive pick does (CIV-4870)', () => {
  it('has fixture feeds to compare', () => expect(feeds.length).toBeGreaterThan(20));
  it.each(feeds)('%s: same service end and feed_version, top level and in a folder', async name => {
    for (const folder of ['', 'gtfs/']) {
      const body = await zipOf(resolve(root, name), folder);
      const peeked = await peekFeedDates(body);
      expect({ expiry: peeked.feedExpiry, version: peeked.feedVersion }).toEqual(await oldReadFeedInfo(body));
    }
  });
  it('an unreadable zip reads as unknown both ways', async () => {
    const junk = Buffer.from('not a zip');
    const peeked = await peekFeedDates(junk);
    expect({ expiry: peeked.feedExpiry, version: peeked.feedVersion }).toEqual(await oldReadFeedInfo(junk));
  });
});
