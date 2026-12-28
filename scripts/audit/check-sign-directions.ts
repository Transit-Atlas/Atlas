#!/usr/bin/env tsx
/**
 * CIV-7708: keeps an agency's listed direction names (config `directionLabels`) the same as its buses' own signs. The published
 * timetable file keeps each sign as the agency wrote it; the route file doesn't. The daily feed check runs this, so a new
 * timetable can't leave an old name in place. Reads only, unless --write.
 *
 *   npx tsx scripts/audit/check-sign-directions.ts [miway]           fails when a listed route's names differ from its signs
 *   npx tsx scripts/audit/check-sign-directions.ts miway --write     also lists every route whose card says something else
 */
import '../ops/count-reads.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildCurrentRoute } from '../../shared/routeCardRoute';
import { buildDirectionGroups } from '../../shared/routeCardDirectionGroups';
import { buildRouteFacts } from '../../shared/routeFacts';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths';
import { DAY_TYPES } from '../../shared/rules/days';
import { PERIOD_KEYS } from '../../shared/rules/periods';
import { signDirectionPair, type SignWord } from '../../shared/signDirection';
import { ranDirectly } from '../lib/ranDirectly.ts';

/** The agencies whose list comes from their signs. */
const SIGN_LISTED = ['miway'];
const DATA = `${(process.env.R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, '')}/atlas`;

export interface SignTimetable { routes: [string, string][]; headsigns: string[]; trips: [number, number | null, ...unknown[]][]; tripDirections?: (number | null)[] }
export type SignsByRoute = Record<string, Record<0 | 1, string[]>>;
type Labels = Record<string, Record<string, string>>;

export function signsByRoute(t: SignTimetable): SignsByRoute {
  const found: Record<string, Record<0 | 1, Set<string>>> = {};
  t.trips.forEach(([route, sign], i) => {
    const way = t.tripDirections?.[i];
    if (way !== 0 && way !== 1) return;
    (found[t.routes[route][1]] ??= { 0: new Set(), 1: new Set() })[way].add(sign == null ? '' : t.headsigns[sign]);
  });
  return Object.fromEntries(Object.entries(found).map(([r, s]) => [r, { 0: [...s[0]].sort(), 1: [...s[1]].sort() }]));
}

/** What is wrong with a list, one line a route. */
export function signMismatches(labels: Labels, signs: SignsByRoute): string[] {
  return Object.entries(labels).flatMap(([route, listed]) => {
    if (!signs[route]) return [`${route}: listed, but the timetable has no such route`];
    const pair = signDirectionPair(signs[route], route);
    if (!pair) return [`${route}: its signs no longer give one direction each way (${[...signs[route][0], ...signs[route][1]].slice(0, 4).join('; ')})`];
    return pair[0] === listed['0'] && pair[1] === listed['1'] ? [] : [`${route}: listed as ${listed['0']} and ${listed['1']}, signed ${pair[0]} and ${pair[1]}`];
  });
}

/** Routes with a clear pair of signs whose card, left to the line's shape, says something else on any day or part of the day. */
export function routesToList(features: GeoJSON.Feature[], slug: string, signs: SignsByRoute): Record<string, Record<0 | 1, SignWord>> {
  normalizeRouteFilterFeatures(features as never);
  const layers = { [slug]: { type: 'FeatureCollection', features } as GeoJSON.FeatureCollection };
  const keys = new Set(features.filter(f => f.properties?.routeId && f.properties.stopId == null).map(f => buildRouteFacts(f.properties as never, slug).key));
  const list: Record<string, Record<0 | 1, SignWord>> = {};
  for (const key of keys) for (const day of DAY_TYPES) for (const period of PERIOD_KEYS) {
    const route = buildCurrentRoute(key, layers, day, period);
    const name = route?.routeShortName;
    const pair = name && signs[name] ? signDirectionPair(signs[name], name) : null;
    if (!pair || list[name!]) continue;
    if (buildDirectionGroups(route as never, period).some(g => g.boundLabel && g.boundLabel !== pair[g.dirId as 0 | 1])) list[name!] = pair;
  }
  return list;
}

async function read<T>(file: string): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(`${DATA}/${file}?atlas_internal=1`, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      return await res.json() as T;
    } catch (e) {
      if (tries === 3) throw new Error(`${file} couldn't be read, so the signs weren't checked: ${(e as Error).message}`);
      await new Promise(done => setTimeout(done, 5_000 * tries));
    }
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const slugs = args.filter(a => !a.startsWith('--'));
  let wrong = 0;
  for (const slug of slugs.length ? slugs : SIGN_LISTED) {
    const path = `config/agencies/${slug}.json`;
    const config = JSON.parse(readFileSync(path, 'utf8')) as { directionLabels?: Labels };
    const signs = signsByRoute(await read<SignTimetable>(`${slug}-timetable.json`));
    if (args.includes('--write')) {
      const file = await read<GeoJSON.FeatureCollection>(`${slug}.json`);
      const before = Object.keys(config.directionLabels ?? {}).length;
      config.directionLabels = { ...config.directionLabels, ...routesToList(file.features, slug, signs) } as Labels;
      writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
      console.log(`${slug}: ${before} routes listed before, ${Object.keys(config.directionLabels).length} now`);
    }
    const problems = signMismatches(config.directionLabels ?? {}, signs);
    for (const p of problems) console.log(`${slug} ${p}`);
    console.log(`${slug}: ${Object.keys(config.directionLabels ?? {}).length} listed routes checked against their signs, ${problems.length} differ`);
    wrong += problems.length;
  }
  if (wrong) process.exit(1);
}

if (ranDirectly(import.meta.url)) await main();
