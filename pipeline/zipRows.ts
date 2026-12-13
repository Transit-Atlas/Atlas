/**
 * CIV-4272: finding a GTFS file in a zip and reading its rows, once. Feed checks and audits all need "stop_times.txt,
 * at the top level or inside a folder"; they used to each carry their own copy.
 */
import type JSZip from 'jszip';
import { parseCsv } from './parseGtfs.js';

/** The named file's zip entry: an exact top-level match first, else the first file inside any folder; null when absent. */
export function zipEntry(zip: JSZip, name: string): JSZip.JSZipObject | null {
  return zip.file(name) ?? zip.file(Object.keys(zip.files).find(f => f.endsWith(`/${name}`) && !zip.files[f].dir) ?? '') ?? null;
}

/** The named file's rows (an empty list when the zip has no such file). */
export async function zipCsvRows(zip: JSZip, name: string): Promise<Array<Record<string, string>>> {
  const entry = zipEntry(zip, name);
  return entry ? parseCsv<Record<string, string>>(await entry.async('text')) : [];
}
