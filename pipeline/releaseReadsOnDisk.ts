/**
 * CIV-7818: a map update's release check runs twice, before the upload and at publish, and read every live agency's files from
 * storage both times. A release's agency files never change once they are up, so the second check reads the first one's copies.
 * Only a run that sets ATLAS_RELEASE_READS (a folder on its own machine) keeps them. The release pointer and every other file
 * are always read from storage, so a live release that changed between the two checks is still seen.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { releaseAgenciesPrefix } from '../shared/rules/paths.js';

const AGENCY_FILE = new RegExp(`^${releaseAgenciesPrefix('release-[a-z0-9]+')}/[A-Za-z0-9._-]+\\.json$`);
let copies = 0;

export function keptOnDisk(get: (key: string) => Promise<string | null>, dir = process.env.ATLAS_RELEASE_READS): (key: string) => Promise<string | null> {
  if (!dir) return get;
  return async key => {
    if (!AGENCY_FILE.test(key)) return get(key);
    const file = join(dir, key);
    try { return readFileSync(file, 'utf8'); } catch { /* not read yet */ }
    const text = await get(key);
    if (text === null) return null; // a missing file is asked for again
    try {
      mkdirSync(dirname(file), { recursive: true });
      // Whole or not at all: a run cut off part-way leaves no half file for the next check.
      const part = `${file}.${process.pid}-${++copies}`;
      writeFileSync(part, text);
      renameSync(part, file);
    } catch { /* no room: the next check reads storage */ }
    return text;
  };
}
