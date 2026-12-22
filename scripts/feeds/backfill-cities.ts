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
import { R2_PUBLIC_URL } from '../../shared/config';

const root = resolve(import.meta.dirname, '..', '..');
const sourceDir = resolve(root, 'config/agencies');
const write = process.argv.includes('--write');
const missingOnly = process.argv.includes('--missing');
const onlySlugs = process.argv.slice(2).filter(a => a !== '--write' && a !== '--missing');

const files = readdirSync(sourceDir)
  .filter(name => name.endsWith('.json'))
  .filter(name => name !== 'order.json');

let updated = 0;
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

  const stopsUrl = `${R2_PUBLIC_URL}/atlas/${agency.slug}-stops.json`;
  try {
    const res = await fetch(stopsUrl);
    if (!res.ok) { skippedNoStops++; continue; }
    const data = await res.json() as Record<string, { lat: number; lon: number }>;
    const stops = Object.values(data);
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
    console.log(`${agency.slug}${agency.displayArea ? ` (displayArea ${agency.displayArea})` : ''}: ${before.slice(0, 3).join(' / ') || '(none)'} -> ${cities.slice(0, 3).join(' / ')} [${source}]`);
    if (!write) continue;
    agency.cities = cities;
    writeFileSync(path, `${JSON.stringify(agency, null, 2)}\n`);
  } catch (err) {
    failed.push(agency.slug);
    console.error(`${agency.slug}: FAILED — ${(err as Error).message}`);
  }
}

console.log(`\n${write ? 'Updated' : 'Would update'} ${updated} agencies (${firstChanged} first-city changes; sources ${JSON.stringify(sources)}). No-stops: ${skippedNoStops}. No-gazetteer-match: ${skippedNoMatch}. Failed: ${failed.length}${failed.length ? ` (${failed.join(', ')})` : ''}.`);
