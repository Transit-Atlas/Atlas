#!/usr/bin/env npx tsx
/**
 * CIV-3282 / #1983: read-only check that every agency config points at that agency's feed. Lists:
 *   - wrong place: the config's center is outside, and more than HOME_MAX_KM from, the live stops and route line ends.
 *     The small stops file is read first; only agencies it flags have their route file read, since the stops file can
 *     cover one corridor of a network (Ontario Northland: 8 of 220 stops).
 *   - shared feeds: configs that read one feed URL and take the same thing out of it
 *   - name mismatches (--names): the feed's agency.txt agency_name shares no word with the config's names. Reads only
 *     agency.txt from each feed URL with HTTP range requests; a server without range support is listed as unchecked.
 *
 * Usage: npm run audit-agency-identity [-- --names] [--json tmp/agency-identity.json] [--slug <slug>]
 * Writes nothing to R2.
 */
import '../../shared/count-reads.mjs';
import { agencyIdMatches, agencyIdPickFrom } from '../../pipeline/filterGtfs.js';
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { R2_PUBLIC_URL } from '../../shared/config.js';
import { parseCsv } from '../../pipeline/parseGtfs.js';
import { liveBaselinePrefixesBySlug, publicBucketGetter, summarizeArtifact } from '../../pipeline/releaseDiff.js';
import {
  configCenter,
  configNames,
  feedNameMismatch,
  HOME_MAX_KM,
  homeCheck,
  sharedFeeds,
  stopsJsonPoints,
  wrongPlace,
  type FeedConfig,
} from '../../pipeline/agencyIdentity.js';
import { mapWithConcurrency } from './auditShared.js';
import { agencyShowsPublicly } from '../../shared/agencyShows.js';

const args = process.argv.slice(2);
const argValue = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : null;
};
const checkNames = args.includes('--names');
const jsonPath = argValue('--json');
const onlySlug = argValue('--slug');

type Config = FeedConfig & Record<string, unknown> & { slug: string };

const agencyDir = resolve('config/agencies');
const configs: Config[] = readdirSync(agencyDir)
  .filter(name => name.endsWith('.json'))
  .map(name => JSON.parse(readFileSync(resolve(agencyDir, name), 'utf8')) as Config)
  .filter(config => !Array.isArray(config) && typeof config.slug === 'string')
  .filter(config => !onlySlug || config.slug === onlySlug);


// ---- agency.txt over HTTP range requests -----------------------------------------------------------------------

async function fetchRange(url: string, start: number, end: number): Promise<Buffer | null> {
  const response = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  if (response.status !== 206) {
    await response.body?.cancel();
    return null;
  }
  return Buffer.from(await response.arrayBuffer());
}

async function fetchSuffix(url: string, length: number): Promise<{ buf: Buffer; total: number } | null> {
  const response = await fetch(url, { headers: { Range: `bytes=-${length}` }, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  const total = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1]);
  if (response.status !== 206 || !Number.isFinite(total)) {
    await response.body?.cancel();
    return null;
  }
  return { buf: Buffer.from(await response.arrayBuffer()), total };
}

/** agency.txt's text, read from the zip's central directory and one entry; null when the server won't serve ranges. */
async function remoteAgencyTxt(url: string): Promise<string | null> {
  const tail = await fetchSuffix(url, 65_557);
  if (!tail) return null;
  const { buf, total } = tail;
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset === 0xffffffff) return null;
  const tailStart = total - buf.length;
  const cd = cdOffset >= tailStart ? buf.subarray(cdOffset - tailStart, cdOffset - tailStart + cdSize) : await fetchRange(url, cdOffset, cdOffset + cdSize - 1);
  if (!cd) return null;
  for (let p = 0; p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50;) {
    const method = cd.readUInt16LE(p + 10);
    const compressed = cd.readUInt32LE(p + 20);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const local = cd.readUInt32LE(p + 42);
    const name = cd.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    if (name.slice(name.lastIndexOf('/') + 1) === 'agency.txt') {
      const header = await fetchRange(url, local, local + 29);
      if (!header || header.readUInt32LE(0) !== 0x04034b50) return null;
      const dataStart = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      const data = compressed ? await fetchRange(url, dataStart, dataStart + compressed - 1) : Buffer.alloc(0);
      if (!data) return null;
      if (method === 0) return data.toString('utf8');
      if (method === 8) return inflateRawSync(data).toString('utf8');
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return '';
}

// ---- run ---------------------------------------------------------------------------------------------------------

interface Row {
  slug: string;
  hidden: boolean;
  nearestKm: number | null;
  insideExtent: boolean;
  wrongPlace: string | null;
  feedNames?: string[];
  nameMismatch?: string | null;
  nameUnchecked?: string;
}

const get = publicBucketGetter(R2_PUBLIC_URL);
const prefixesFor = await liveBaselinePrefixesBySlug(get);

const rows = await mapWithConcurrency(configs, 8, async (config): Promise<Row> => {
  const hidden = !agencyShowsPublicly(config);
  const center = configCenter(config.center);
  let stopsJson: string | null = null;
  let prefixUsed: string | null = null;
  for (const prefix of prefixesFor(config.slug)) {
    stopsJson = await get(`${prefix}/${config.slug}-stops.json`).catch(() => null);
    if (stopsJson) { prefixUsed = prefix; break; }
  }
  let home = center ? homeCheck(center, stopsJsonPoints(stopsJson)) : null;
  if (center && prefixUsed && wrongPlace(center, home)) {
    // Same points as the release gate: stops plus every route line's ends.
    const geojson = await get(`${prefixUsed}/${config.slug}.json`).catch(() => null);
    const placePoints = geojson ? summarizeArtifact(geojson, stopsJson, config.slug).placePoints : null;
    if (placePoints?.length) home = homeCheck(center, placePoints);
  }
  const row: Row = { slug: config.slug, hidden, nearestKm: home?.nearestKm ?? null, insideExtent: home?.insideExtent ?? false, wrongPlace: wrongPlace(center, home) };
  if (checkNames) {
    if (typeof config.feedUrl !== 'string' || config.feedApiKeyEnvVar || /\{[A-Z_]+\}/.test(config.feedUrl)) {
      row.nameUnchecked = 'no public feed URL';
    } else {
      try {
        const text = await remoteAgencyTxt(config.feedUrl);
        if (text == null) row.nameUnchecked = 'server does not serve byte ranges';
        else {
          const agencies = parseCsv(text) as Array<Record<string, string>>;
          const pick = agencyIdPickFrom(config.agencyId);
          row.feedNames = [...new Set(agencies.filter(a => !pick || agencyIdMatches(pick, a.agency_id ?? '')).map(a => a.agency_name).filter(Boolean))];
          row.nameMismatch = feedNameMismatch(configNames(config), row.feedNames);
        }
      } catch (error) {
        row.nameUnchecked = error instanceof Error ? error.message : String(error);
      }
    }
  }
  return row;
});

const shared = sharedFeeds(configs);
const misplaced = rows.filter(row => row.wrongPlace).sort((a, b) => (b.nearestKm ?? 0) - (a.nearestKm ?? 0));
const noStops = rows.filter(row => row.nearestKm == null);
const near = rows.filter(row => row.nearestKm != null && !row.wrongPlace && row.nearestKm > HOME_MAX_KM / 2)
  .sort((a, b) => (b.nearestKm ?? 0) - (a.nearestKm ?? 0));

const tag = (row: Row) => (row.hidden ? ' (hidden)' : '');
console.log(`Agency identity audit: ${rows.length} configs, live data from ${prefixesFor('<slug>').join(' then ')}`);
console.log(`\nWrong place (center outside, and more than ${HOME_MAX_KM} km from, the stops and route line ends): ${misplaced.length}`);
for (const row of misplaced) console.log(`  ${row.slug}${tag(row)}: ${Math.round(row.nearestKm!)} km`);
console.log(`\nPassing, but more than ${HOME_MAX_KM / 2} km from the nearest stop: ${near.length}`);
for (const row of near) console.log(`  ${row.slug}${tag(row)}: ${row.nearestKm!.toFixed(1)} km${row.insideExtent ? ', inside the stops\' and lines\' extent' : ''}`);
console.log(`\nShared feeds (one URL, same pick, 2+ slugs): ${shared.length}`);
for (const group of shared) console.log(`  ${group.slugs.join(', ')}: ${group.feedUrl}`);
if (checkNames) {
  const mismatched = rows.filter(row => row.nameMismatch);
  const unchecked = rows.filter(row => row.nameUnchecked);
  console.log(`\nName mismatches: ${mismatched.length} (unchecked ${unchecked.length})`);
  for (const row of mismatched) console.log(`  ${row.slug}${tag(row)}: ${row.nameMismatch}`);
}
console.log(`\nNo live stops file or no center: ${noStops.length}`);
for (const row of noStops) console.log(`  ${row.slug}${tag(row)}`);

if (jsonPath) {
  mkdirSync(dirname(resolve(jsonPath)), { recursive: true });
  writeFileSync(resolve(jsonPath), JSON.stringify({ prefixes: prefixesFor('<slug>'), rows, shared }, null, 2));
  console.log(`\nWrote ${jsonPath}`);
}
