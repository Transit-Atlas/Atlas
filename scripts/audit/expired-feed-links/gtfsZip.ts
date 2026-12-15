import JSZip from 'jszip';
import { latestAdvertisedServiceDate, effectiveFeedStart } from '../../../pipeline/feedFreshness';
import { parseCsv } from '../../../pipeline/parseGtfs';
import { MAX_UNZIPPED_ENTRY_BYTES } from './config';

export async function readCapped(response: Response, cap: number): Promise<{ bytes: Uint8Array; complete: boolean; isZip: boolean }> {
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let complete = true;
  let isZip: boolean | null = null;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (isZip === null && size >= 4) {
      const head = Buffer.concat(chunks).subarray(0, 4);
      isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
    }
    // Stop early: a page is never read past its first bytes, a zip never past the size cap.
    if (isZip === false || size > cap) {
      complete = false;
      await reader.cancel().catch(() => undefined);
      break;
    }
  }
  return { bytes: Buffer.concat(chunks), complete, isZip: isZip === true };
}

export class EntryTooLargeError extends Error {}

/** Unpacks one file of a zip, stopping as soon as it grows past the cap (a small zip can unpack to gigabytes). */
function readEntryText(file: JSZip.JSZipObject, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = file.nodeStream('nodebuffer');
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= maxBytes) {
        chunks.push(chunk);
        return;
      }
      // Paused for good: nothing more of this file is unpacked.
      stream.pause();
      stream.removeAllListeners('data');
      reject(new EntryTooLargeError());
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

/**
 * First and last service date of a GTFS zip, or that it is not one. The dates come from the
 * service calendar (calendar.txt and added dates in calendar_dates.txt); feed_info.txt is only
 * used when the zip has no calendar dates, because its end date can outlast the real service.
 * Throws when a file in it unpacks past the cap.
 */
export async function inspectGtfsZip(
  bytes: Uint8Array,
  maxEntryBytes = MAX_UNZIPPED_ENTRY_BYTES,
): Promise<{ isGtfs: boolean; expiry: string | null; start: string | null }> {
  const zip = await JSZip.loadAsync(bytes);
  const entry = (name: string) => {
    const path = Object.keys(zip.files).find(f => (f === name || f.endsWith(`/${name}`)) && !zip.files[f].dir);
    return path ? zip.file(path) : null;
  };
  const rows = async (name: string) => {
    const file = entry(name);
    if (!file) return [] as Array<Record<string, string>>;
    return parseCsv<Record<string, string>>(await readEntryText(file, maxEntryBytes));
  };
  if (!entry('routes.txt') || !entry('stops.txt') || !entry('trips.txt')) return { isGtfs: false, expiry: null, start: null };
  const calendar = await rows('calendar.txt');
  const calendarDates = await rows('calendar_dates.txt');
  const feedInfo = (await rows('feed_info.txt'))[0];
  return {
    isGtfs: true,
    expiry: latestAdvertisedServiceDate({ calendarEnds: calendar.map(row => row.end_date), calendarDates })
      ?? latestAdvertisedServiceDate({ feedInfoEnd: feedInfo?.feed_end_date }),
    start: effectiveFeedStart({ feedInfoStart: feedInfo?.feed_start_date, calendarStarts: calendar.map(row => row.start_date), calendarDates }),
  };
}
