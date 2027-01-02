#!/usr/bin/env npx tsx
/**
 * CIV-7362: takes agencies still waiting for their first data release (shared/awaitingFirstRelease.ts) out of the catalogs the site is about to ship. Only the site's
 * own build runs it (package.json, build and build:vercel): the map update reads the full catalogs, or it would never build those agencies' files.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { awaitingFirstRelease, withoutAgencies } from '../../shared/awaitingFirstRelease';
import { CATALOG_MODES } from '../agencyIndexGeneration.js';

const root = resolve(import.meta.dirname, '../..');
const pages = (JSON.parse(readFileSync(resolve(root, 'shared/data/agency-pages.json'), 'utf8')) as { agencies: Array<{ slug: string }> }).agencies;
const waiting = new Set(awaitingFirstRelease(pages));
if (waiting.size) for (const mode of CATALOG_MODES) {
  const file = resolve(root, 'public/data', `catalog-${mode}.json`);
  writeFileSync(file, `${JSON.stringify(withoutAgencies(JSON.parse(readFileSync(file, 'utf8')) as { agencyCount: number; agencies: Array<{ slug: string }> }, waiting))}\n`);
}
console.log(waiting.size ? `Left out of the site until a data release holds them: ${[...waiting].join(', ')}` : 'No agency is waiting for its first data release.');
