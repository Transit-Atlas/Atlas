/**
 * CIV-4272: finding a GTFS file in a zip and reading its rows, once. Feed checks and audits all need "stop_times.txt,
 * at the top level or inside a folder"; they used to each carry their own copy. Entries are unpacked whole here, so
 * they are refused past the shared size limits (feedSizeLimits.ts) before any unpacking starts.
 */
import type JSZip from 'jszip';
import { FEED_ZIP_ENTRY_MAX_BYTES, FEED_ZIP_TOTAL_MAX_BYTES } from './feedSizeLimits.js';
import { parseCsv } from './parseGtfs.js';

/** Size ceilings for one zip's unpacked entries; the defaults are the shared feed limits. */
export interface ZipSizeLimits {
  maxEntryBytes?: number;
  maxTotalBytes?: number;
}

/** The named file's zip entry: an exact top-level match first, else the first file inside any folder; null when absent. */
export function zipEntry(zip: JSZip, name: string): JSZip.JSZipObject | null {
  return zip.file(name) ?? zip.file(Object.keys(zip.files).find(f => f.endsWith(`/${name}`) && !zip.files[f].dir) ?? '') ?? null;
}

/** Declared unpacked size from the central directory (the internal JSZip reads, as parseGtfs does); undefined when absent. */
function declaredUnpackedSize(entry: JSZip.JSZipObject): number | undefined {
  const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) ? size : undefined;
}

/** Why this zip is too large once unzipped (one entry, or all its files together), or null when it is within the limits. */
export function zipSizeProblem(zip: JSZip, limits: ZipSizeLimits = {}): string | null {
  const maxEntryBytes = limits.maxEntryBytes ?? FEED_ZIP_ENTRY_MAX_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? FEED_ZIP_TOTAL_MAX_BYTES;
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const size = declaredUnpackedSize(entry);
    if (size === undefined) continue;
    if (size > maxEntryBytes) return `${entry.name} is too large once unzipped (${size} bytes, limit ${maxEntryBytes} bytes)`;
    total += size;
  }
  if (total > maxTotalBytes) return `zip is too large once unzipped (${total} bytes across its files, limit ${maxTotalBytes} bytes)`;
  return null;
}

/** The named file's rows (an empty list when the zip has no such file). */
export async function zipCsvRows(zip: JSZip, name: string, limits: ZipSizeLimits = {}): Promise<Array<Record<string, string>>> {
  const entry = zipEntry(zip, name);
  if (!entry) return [];
  const problem = zipSizeProblem(zip, limits);
  if (problem) throw new Error(problem);
  const text = await entry.async('text');
  const maxEntryBytes = limits.maxEntryBytes ?? FEED_ZIP_ENTRY_MAX_BYTES;
  // Backstop for an entry with no declared size: JSZip's own length probe covers the declared ones.
  if (declaredUnpackedSize(entry) === undefined && Buffer.byteLength(text) > maxEntryBytes) {
    throw new Error(`${entry.name} is too large once unzipped (over ${maxEntryBytes} bytes, limit ${maxEntryBytes} bytes)`);
  }
  return parseCsv<Record<string, string>>(text);
}
