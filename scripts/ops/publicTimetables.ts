/** CIV-7761: whose timetables cloud jobs may hand to each other. The hand-over is a public file, so only what the public address already serves. */
import { existsSync, readFileSync } from 'node:fs';
import { publicCatalogSlugs } from '../../pipeline/releaseGuard.js';

/** The bucket behind the public data address. */
const PUBLIC_BUCKET = 'atlas';
/** The public agencies' slugs, as the site's own list has them; none for another bucket or without that list, so nothing is kept. */
export function publicTimetableSlugs(bucket: string, index = 'public/data/index.json'): ReadonlySet<string> {
  if (bucket !== PUBLIC_BUCKET || !existsSync(index)) return new Set();
  return new Set(publicCatalogSlugs((JSON.parse(readFileSync(index, 'utf8')) as { agencies: Array<Record<string, unknown>> }).agencies));
}
