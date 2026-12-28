/** CIV-7610: a release built and checked on this machine, waiting to be uploaded: where it is, and which files are already up. */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

/** build-pmtiles' folder. */
export const BUILD_DIR = 'tmp/geojson-build';
/** The release's agency files in it, named as under agencies/. */
export const RELEASE_AGENCIES_DIR = 'release-agencies';
/** What to upload: the manifest, the agency files' names and the search files. Written last, once every check has passed. */
export const BUILT_RELEASE_FILE = 'built-release.json';

/**
 * Whether R2 already holds this file as built. R2 gives the content's MD5 for a file sent in one piece. A large one sent in
 * parts has none, so it counts by size: its key belongs to this one build, and R2 shows it only once every part is in.
 */
export function uploadedAsBuilt(filePath: string, inR2: { size: number | null; etag?: string | null } | undefined): boolean {
  if (!inR2 || inR2.size !== statSync(filePath).size) return false;
  if (/^[0-9a-f]{32}-\d+$/.test(inR2.etag ?? '')) return true;
  return inR2.etag === createHash('md5').update(readFileSync(filePath)).digest('hex');
}
