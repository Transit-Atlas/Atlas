/**
 * CIV-5172 (Atlas-Internal#1604): a dry run's two sides must read the same archived zips. Each side used to list
 * gtfs/archive/<slug>/ when it got to that agency, so a zip uploaded between the two reads (Omaha in run 48888929976:
 * the base read the November zip, the change the one uploaded 33 minutes after both started) made a feed difference
 * look like the code's. dryrun-tag.yml's plan job now lists the whole archive once (scripts/ops/pin-archive-listing.ts)
 * and both sides pick from that one listing, by their own code's pick rule, through ATLAS_ARCHIVE_LISTING.
 */
import { readFileSync } from 'node:fs';
import type { R2ObjectInfo } from './r2.js';

export const ARCHIVE_LISTING_ENV = 'ATLAS_ARCHIVE_LISTING';
export const ARCHIVE_LISTING_PREFIX = 'gtfs/archive/';

export interface ArchiveListingFile {
  listedAt: string;
  prefix: string;
  objects: Array<{ key: string; lastModified: string | null; size: number | null }>;
}

export function serializeArchiveListing(objects: readonly R2ObjectInfo[], listedAt: Date): ArchiveListingFile {
  return {
    listedAt: listedAt.toISOString(),
    prefix: ARCHIVE_LISTING_PREFIX,
    objects: objects
      .filter(o => o.key.startsWith(ARCHIVE_LISTING_PREFIX))
      .map(o => ({ key: o.key, lastModified: o.lastModified ? o.lastModified.toISOString() : null, size: o.size ?? null }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
  };
}

export function parseArchiveListing(text: string): ArchiveListingFile {
  const file = JSON.parse(text) as ArchiveListingFile;
  if (file?.prefix !== ARCHIVE_LISTING_PREFIX || !Array.isArray(file.objects) || typeof file.listedAt !== 'string') {
    throw new Error(`${ARCHIVE_LISTING_ENV}: not an archive listing (expected prefix ${ARCHIVE_LISTING_PREFIX}, listedAt and objects)`);
  }
  return file;
}

/** The listing's objects under one prefix (gtfs/archive/<slug>/), as r2ListArchiveObjects returns them. */
export function pinnedArchiveObjects(file: ArchiveListingFile, prefix: string): R2ObjectInfo[] {
  if (!prefix.startsWith(file.prefix)) throw new Error(`${ARCHIVE_LISTING_ENV}: ${prefix} is outside the pinned listing (${file.prefix})`);
  return file.objects
    .filter(o => o.key.startsWith(prefix))
    .map(o => ({ key: o.key, lastModified: o.lastModified ? new Date(o.lastModified) : null, size: o.size }));
}

/**
 * The archive lister a rebuild reads: the pinned listing when ATLAS_ARCHIVE_LISTING names one, else the live archive.
 * A named file that can't be read stops the run (fail closed: a silent fallback would read the live archive again).
 */
export function archiveLister(
  live: (prefix: string) => Promise<R2ObjectInfo[]>,
  env: NodeJS.ProcessEnv = process.env,
  read: (path: string) => string = path => readFileSync(path, 'utf8'),
): { list: (prefix: string) => Promise<R2ObjectInfo[]>; pinnedAt: string | null } {
  const path = env[ARCHIVE_LISTING_ENV]?.trim();
  if (!path) return { list: live, pinnedAt: null };
  const file = parseArchiveListing(read(path));
  return { list: async prefix => pinnedArchiveObjects(file, prefix), pinnedAt: file.listedAt };
}

/** Folders of the archive a process lists one by one before it takes the whole listing instead: that is about 5 requests of 1,000 files each. */
export const ARCHIVE_FOLDERS_LISTED_ALONE = 5;

/**
 * CIV-7818: a lister for a job that only reads. A count over every agency listed the archive once for each, and a listing is billed like a write:
 * after ARCHIVE_FOLDERS_LISTED_ALONE folders the whole archive is listed once and answers the rest. Asked for the same folder again, it doesn't ask
 * storage again. A listing that fails is not kept.
 */
export function listArchiveOnce(live: (prefix: string) => Promise<R2ObjectInfo[]>): (prefix: string) => Promise<R2ObjectInfo[]> {
  const listed = new Map<string, Promise<R2ObjectInfo[]>>();
  const ask = (prefix: string) => {
    let p = listed.get(prefix);
    if (!p) { listed.set(prefix, p = live(prefix)); p.catch(() => listed.delete(prefix)); }
    return p;
  };
  return async prefix => {
    if (!prefix.startsWith(ARCHIVE_LISTING_PREFIX)) return live(prefix);
    if (!listed.has(prefix) && (listed.has(ARCHIVE_LISTING_PREFIX) || listed.size >= ARCHIVE_FOLDERS_LISTED_ALONE)) return (await ask(ARCHIVE_LISTING_PREFIX)).filter(o => o.key.startsWith(prefix));
    return [...await ask(prefix)];
  };
}

/** CIV-6370: the listing ATLAS_ARCHIVE_LISTING names, read once per process; null when none is named. A named file that
 * can't be read stops the run, as archiveLister does. */
let pinnedCache: { path: string; file: ArchiveListingFile } | null = null;
export function pinnedArchiveListing(env: NodeJS.ProcessEnv = process.env): ArchiveListingFile | null {
  const path = env[ARCHIVE_LISTING_ENV]?.trim();
  if (!path) return null;
  if (pinnedCache?.path !== path) pinnedCache = { path, file: parseArchiveListing(readFileSync(path, 'utf8')) };
  return pinnedCache.file;
}
