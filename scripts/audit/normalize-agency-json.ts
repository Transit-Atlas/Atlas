#!/usr/bin/env npx tsx
/**
 * CIV-4240: brings each agency route JSON in a folder to the form the app and the tile build read, with this checkout's
 * own code (normalizeRouteFilterFeatures: worst-direction stamps, CIV-3748's steady row figures...). Those stamps are
 * made at load time and not in the agency JSON a dry run builds (a release saves some of them, pipeline/saveCardMarks.ts), so a dry-run compare of the raw files can't see a change to
 * them. Each dry-run side runs this on its own copies before upload (rebuild-release.yml), so the base is stamped by
 * the base's code and the change by the change's; compare-dry-runs.ts then diffs what each side would show.
 *
 * Marks each file with LOAD_NORMALIZED_KEY so the compare knows not to stamp it again with its own code.
 *
 * Run: npx tsx scripts/audit/normalize-agency-json.ts <dir>
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize.js';

/** Top-level key on a normalized agency file (a FeatureCollection may carry extra members). */
export const LOAD_NORMALIZED_KEY = 'atlasLoadNormalized';

type Collection = { features?: Array<{ properties?: Record<string, unknown> | null }>; [LOAD_NORMALIZED_KEY]?: boolean };

/** Stamps one agency file's features as loaded; leaves an already-marked file alone. Returns whether it changed it. */
export function normalizeAgencyCollection(fc: Collection): boolean {
  if (fc[LOAD_NORMALIZED_KEY] === true) return false;
  normalizeRouteFilterFeatures(fc.features ?? []);
  fc[LOAD_NORMALIZED_KEY] = true;
  return true;
}

function main(): void {
  const dir = process.argv[2];
  if (!dir) throw new Error('Usage: npx tsx scripts/audit/normalize-agency-json.ts <dir>');
  let done = 0;
  for (const name of readdirSync(resolve(dir))) {
    if (!name.endsWith('.json')) continue;
    const path = join(resolve(dir), name);
    const fc = JSON.parse(readFileSync(path, 'utf8')) as Collection;
    if (normalizeAgencyCollection(fc)) { writeFileSync(path, JSON.stringify(fc)); done++; }
  }
  console.log(`Normalized ${done} agency files as loaded.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
