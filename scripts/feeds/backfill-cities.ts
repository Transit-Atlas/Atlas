#!/usr/bin/env npx tsx
/**
 * Derive a `cities` list per agency from its real stop coordinates and, with --write, write it into
 * config/agencies/{slug}.json. Run `npm run build:agency-index` after.
 *
 * CIV-5354: cities are ranked by the agency's stops inside each city's official boundary (pipeline/cityBoundaries.ts,
 * US and Canada), with a 5% floor; elsewhere the nearest-gazetteer count, else the list the agency already has
 * (citiesForAgency). Without --write it is a dry run: it prints each agency whose list or first city would change.
 * CIV-6414: --missing touches only agencies with no list yet; the write refresh runs it (refresh-feeds.yml), so a new
 * agency gets its list from the first refresh that publishes its stops, and existing lists only change by hand.
 *
 *   npx tsx scripts/feeds/backfill-cities.ts [--write] [--missing] [slug ...]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { citiesForAgency } from '../../pipeline/deriveCities';
import { fetchCityBoundaries, type Bbox } from '../../pipeline/cityBoundaries';
import { r2Get } from '../../pipeline/r2';
import { publicBucketGetter } from '../../pipeline/releaseDiff';
import { publicNames } from '../../pipeline/publicLogNames';
import { agencyShowsPublicly } from '../../shared/agencyShows';
import { R2_PUBLIC_URL } from '../../shared/config';
import { ranDirectly } from '../lib/ranDirectly';

type Get = (key: string) => Promise<string | null>;
/**
 * CIV-7837: an agency's stops, none when it has no stops file. A read that was refused or broke throws, so it is never taken for an
 * agency with no stops: the map update read the public address, which refuses GitHub's machines, and said "no stops" for 22 agencies.
 */
export async function readStops(slug: string, get: Get): Promise<Array<{ lat: number; lon: number }>> {
  const text = await get(`atlas/${slug}-stops.json`);
  return text === null ? [] : Object.values(JSON.parse(text) as Record<string, { lat: number; lon: number }>);
}

async function main(): Promise<void> {
  const root = resolve(import.meta.dirname, '..', '..');
  const sourceDir = resolve(root, 'config/agencies');
  const write = process.argv.includes('--write');
  const missingOnly = process.argv.includes('--missing');
  const onlySlugs = process.argv.slice(2).filter(a => a !== '--write' && a !== '--missing');

  const files = readdirSync(sourceDir)
    .filter(name => name.endsWith('.json'))
    .filter(name => name !== 'order.json');

  // From storage itself where its keys are set (the map update), the public address on a Mac.
  const get: Get = process.env.R2_ACCESS_KEY_ID ? r2Get : publicBucketGetter(R2_PUBLIC_URL.replace(/\/$/, ''));

  // CIV-7853: the map update's log is public, so a hidden agency is only counted in it.
  const isPublic = (slug: string) => agencyShowsPublicly({ slug });
  let updated = 0;
  let hiddenUpdated = 0;
  let firstChanged = 0;
  const sources: Record<string, number> = {};
  let skippedNoStops = 0;
  let skippedNoMatch = 0;
  const failed: string[] = [];

  for (const file of files) {
    const path = resolve(sourceDir, file);
    const agency = JSON.parse(readFileSync(path, 'utf8'));
    if (onlySlugs.length > 0 && !onlySlugs.includes(agency.slug)) continue;
    if (missingOnly && Array.isArray(agency.cities) && agency.cities.length > 0) continue;

    try {
      const stops = await readStops(agency.slug, get);
      if (stops.length === 0) { skippedNoStops++; continue; }

      const lats = stops.map(st => st.lat);
      const lons = stops.map(st => st.lon);
      const bbox: Bbox = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
      const { cities, source } = citiesForAgency(stops, await fetchCityBoundaries(bbox), agency.cities ?? []);
      sources[source] = (sources[source] ?? 0) + 1;
      if (cities.length === 0) { skippedNoMatch++; continue; }
      const before: string[] = agency.cities ?? [];
      if (JSON.stringify(before) === JSON.stringify(cities)) continue;
      if (before[0] !== cities[0]) firstChanged++;
      updated++;
      if (!isPublic(agency.slug)) hiddenUpdated++;
      else console.log(`${agency.slug}${agency.displayArea ? ` (displayArea ${agency.displayArea})` : ''}: ${before.slice(0, 3).join(' / ') || '(none)'} -> ${cities.slice(0, 3).join(' / ')} [${source}]`);
      if (!write) continue;
      agency.cities = cities;
      writeFileSync(path, `${JSON.stringify(agency, null, 2)}\n`);
    } catch (err) {
      failed.push(agency.slug);
      console.error(isPublic(agency.slug) ? `${agency.slug}: FAILED — ${(err as Error).message}` : `An agency not on the public site: FAILED — ${(err as Error).message.replaceAll(agency.slug, '(agency)')}`);
    }
  }

  console.log(`\n${write ? 'Updated' : 'Would update'} ${updated} agencies${hiddenUpdated ? `, ${hiddenUpdated} of them not on the public site` : ''} (${firstChanged} first-city changes; sources ${JSON.stringify(sources)}). No-stops: ${skippedNoStops}. No-gazetteer-match: ${skippedNoMatch}. Failed: ${failed.length}${failed.length ? ` (${publicNames(failed, isPublic)})` : ''}.`);
  if (failed.length) process.exitCode = 1;
}

if (ranDirectly(import.meta.url)) await main();
