/**
 * CIV-1092: builds the shared-stretch lines for the corridors prototype into the local public/data only, for the Vite
 * dev server (FEATURES.corridors). Read-only against the live data: it downloads the agency's published timetable and
 * route lines over the public URL and writes nothing to R2. Showing it publicly is a separate decision (Ryan).
 *
 * Usage: npx tsx scripts/corridors/build-local-stretches.ts <slug> [<slug>...]
 * Writes public/data/<slug>-corridors.json (git-ignored), one FeatureCollection with every day type's stretches.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { agencyStretches, type RouteLineFeature } from '../../pipeline/combinedStretches';
import { DEFAULT_R2_PUBLIC_URL, RELEASE_POINTER_KEY, localCorridorsFile } from '../../shared/rules/paths';
import type { Timetable } from '../../shared/timetable';
import { agencyFileKey } from '../../shared/agencyReuse';
import { readReleaseTimetable, sharedTimetableLine, type TimetablePointer } from '../../shared/releaseTimetable';

const base = (process.env.VITE_R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, '');
const getText = async (key: string): Promise<string | null> => { const r = await fetch(`${base}/${key}`); if (r.status === 404) return null; if (!r.ok) throw new Error(`${key}: HTTP ${r.status}`); return r.text(); };
const get = async <T>(key: string): Promise<T> => {
  const res = await fetch(`${base}/${key}`);
  if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
};

const slugs = process.argv.slice(2);
if (!slugs.length) throw new Error('Usage: npx tsx scripts/corridors/build-local-stretches.ts <slug> [<slug>...]');
const release = await get<TimetablePointer>(RELEASE_POINTER_KEY);
for (const slug of slugs) {
  const text = await readReleaseTimetable(release, slug, getText, s => console.warn(sharedTimetableLine(release.releaseId, [s])));
  if (text == null) throw new Error(`${slug}: no timetable.`);
  const timetable = JSON.parse(text) as Timetable;
  const routes = await get<{ features: RouteLineFeature[] }>(agencyFileKey(release, slug));
  const collection = agencyStretches(timetable, routes.features);
  const file = resolve('public/data', localCorridorsFile(slug));
  writeFileSync(file, JSON.stringify(collection));
  console.log(`${slug}: ${collection.features.length} stretch lines -> ${file}`);
}
