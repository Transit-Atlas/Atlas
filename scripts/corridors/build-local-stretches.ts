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
import { findCombinedStretches, stretchFeatures, type RouteLineFeature } from '../../pipeline/combinedStretches';
import { DAY_TYPES } from '../../shared/dayTypes';
import { DEFAULT_R2_PUBLIC_URL, RELEASE_POINTER_KEY, localCorridorsFile } from '../../shared/rules/paths';
import type { Timetable } from '../../shared/timetable';
import { placeOfStop } from './build-local-stretches-lib';

const base = (process.env.VITE_R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, '');
const get = async <T>(key: string): Promise<T> => {
  const res = await fetch(`${base}/${key}`);
  if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
};

const slugs = process.argv.slice(2);
if (!slugs.length) throw new Error('Usage: npx tsx scripts/corridors/build-local-stretches.ts <slug> [<slug>...]');
const release = await get<{ agencyPrefix: string }>(RELEASE_POINTER_KEY);
for (const slug of slugs) {
  const timetable = await get<Timetable>(`atlas/${slug}-timetable.json`);
  const routes = await get<{ features: RouteLineFeature[] }>(`${release.agencyPrefix.replace(/\/$/, '')}/${slug}.json`);
  const placeOf = placeOfStop(timetable);
  const features = DAY_TYPES.flatMap(day => stretchFeatures(findCombinedStretches(timetable, day), routes.features, day, placeOf));
  const file = resolve('public/data', localCorridorsFile(slug));
  writeFileSync(file, JSON.stringify({ type: 'FeatureCollection', features }));
  console.log(`${slug}: ${features.length} stretch lines -> ${file}`);
}
