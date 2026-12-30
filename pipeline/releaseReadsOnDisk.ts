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
const WORKING_COPY = /^atlas\/(?!release\.json$)[a-z0-9-]+\.json$/;
let copies = 0;

type Get = (key: string) => Promise<string | null>;
/** Reads through copies on disk of the files `keeps` names. A missing file is asked for again, unless `missingToo`: it is then an empty file. */
function throughDisk(get: Get, dir: string | undefined, keeps: RegExp, missingToo: boolean): Get {
  if (!dir) return get;
  return async key => {
    if (!keeps.test(key)) return get(key);
    const file = join(dir, key);
    try { return readFileSync(file, 'utf8') || null; } catch { /* not read yet */ }
    const text = await get(key);
    if (!text && !missingToo) return text;
    try {
      mkdirSync(dirname(file), { recursive: true });
      // Whole or not at all: a run cut off part-way leaves no half file for the next check.
      const part = `${file}.${process.pid}-${++copies}`;
      writeFileSync(part, text ?? '');
      renameSync(part, file);
    } catch { /* no room: the next check reads storage */ }
    return text;
  };
}

/**
 * CIV-7950: reads a release's agency files where `pointer` has each one. A reader that takes an agency's folder and adds the file
 * names itself (readLiveSummary: the route file, then its stops) would miss a file the pointer names on its own (shared/agencyReuse.ts).
 * It is here because publishing a release an older commit built takes this file from the newest commit, and shared/agencyReuse.ts not.
 */
export const readsWhereHeld = (pointer: { agencyReuse?: Readonly<Record<string, string>> } | null | undefined, get: Get): Get => key => {
  const holder = AGENCY_FILE.test(key) ? pointer?.agencyReuse?.[key.slice(key.lastIndexOf('/') + 1)] : undefined;
  return get(holder ? `${releaseAgenciesPrefix(holder)}/${key.slice(key.lastIndexOf('/') + 1)}` : key);
};

export const keptOnDisk = (get: Get, dir = process.env.ATLAS_RELEASE_READS): Get => throughDisk(get, dir, AGENCY_FILE, false);

/**
 * CIV-7901: a dry run with a switched feed runs the release check twice, and each time read every hidden agency's working copy, most of
 * which don't exist. For a dry run only: a run that publishes can write these files between its checks, so it always reads storage.
 */
export const keptWorkingCopies = (get: Get, dir = process.env.ATLAS_RELEASE_READS): Get => throughDisk(get, dir, WORKING_COPY, true);
