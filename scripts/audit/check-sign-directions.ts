#!/usr/bin/env tsx
/**
 * CIV-7708: keeps an agency's listed direction names (config `directionLabels`) the same as its buses' own signs. The published
 * timetable file keeps each sign as the agency wrote it; the route file doesn't. The daily feed check runs this, so a new
 * timetable can't leave an old name in place. Reads only, unless --write.
 *
 *   npx tsx scripts/audit/check-sign-directions.ts [miway]           fails when a listed route's names differ from its signs
 *   npx tsx scripts/audit/check-sign-directions.ts miway --write     also lists every route whose card says something else
 */
import '../../shared/count-reads.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildCurrentRoute } from '../../shared/routeCardRoute';
import { buildDirectionGroups } from '../../shared/routeCardDirectionGroups';
import { buildRouteFacts } from '../../shared/routeFacts';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths';
import { DAY_TYPES } from '../../shared/rules/days';
import { PERIOD_KEYS } from '../../shared/rules/periods';
import { signDirection, signDirectionPair, type SignWord } from '../../shared/signDirection';
import { r2Get } from '../../pipeline/r2';
import { ranDirectly } from '../lib/ranDirectly.ts';

/** The agencies whose list comes from their signs. `endWord`: their signs give the direction as a full word at the end (signDirection). */
const SIGN_LISTED: Record<string, { endWord: boolean }> = { miway: { endWord: false }, brampton: { endWord: true }, calgary: { endWord: true }, guelph: { endWord: true } };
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

/** The way most of a route's trips are signed, each direction, on any day; null where most signs give none. */
export type SignedRoutes = Record<string, Record<0 | 1, SignWord | null>>;
export function mostSigned(t: SignTimetable, endWord = false): SignedRoutes {
  const trips: Record<string, Record<0 | 1, Map<SignWord | null, number>>> = {};
  t.trips.forEach(([route, sign], i) => {
    const way = t.tripDirections?.[i];
    if (way !== 0 && way !== 1) return;
    const name = t.routes[route][1];
    const said = (trips[name] ??= { 0: new Map(), 1: new Map() })[way];
    const word = signDirection(sign == null ? '' : t.headsigns[sign], name, endWord);
    said.set(word, (said.get(word) ?? 0) + 1);
  });
  const most = (m: Map<SignWord | null, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return Object.fromEntries(Object.entries(trips).map(([r, w]) => [r, { 0: most(w[0]), 1: most(w[1]) }]));
}

/** Listed routes the timetable has no signs for: said, not a fault, and they keep their names (Calgary 720; Strategy, 2026-12-27). */
export const unsignedRoutes = (labels: Labels, signed: SignedRoutes): string[] => Object.keys(labels).filter(route => !signed[route]);

/** What is wrong with a list, one line a route: read by most trips, since a few can be signed another way (Brampton 51 and 57 on Saturdays). */
export function signMismatches(labels: Labels, signed: SignedRoutes): string[] {
  return Object.entries(labels).flatMap(([route, listed]) => {
    const now = signed[route];
    return !now || (now[0] === listed['0'] && now[1] === listed['1']) ? [] : [`${route}: listed as ${listed['0']} and ${listed['1']}, signed ${now[0] ?? 'with no direction'} and ${now[1] ?? 'with no direction'}`];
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

/**
 * From storage itself where the storage keys are set (the daily check): Cloudflare answers GitHub's machines 403 at the public
 * address (CIV-7817). r2Get tries again by itself when storage fails, so a file costs one read.
 */
export async function readSaved<T>(file: string, waitMs = 5_000): Promise<T> {
  const unread = (why: string) => new Error(`${file} couldn't be read, so the signs weren't checked: ${why}`);
  if (process.env.R2_ACCESS_KEY_ID) {
    const text = await r2Get(`atlas/${file}`).catch((e: Error) => { throw unread(e.message); });
    if (text === null) throw unread("it isn't in storage");
    return JSON.parse(text) as T;
  }
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(`${DATA}/${file}?atlas_internal=1`, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      return await res.json() as T;
    } catch (e) {
      if (tries === 3) throw unread((e as Error).message);
      await new Promise(done => setTimeout(done, waitMs * tries));
    }
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const slugs = args.filter(a => !a.startsWith('--'));
  let wrong = 0;
  for (const slug of slugs.length ? slugs : Object.keys(SIGN_LISTED)) {
    const path = `config/agencies/${slug}.json`;
    const config = JSON.parse(readFileSync(path, 'utf8')) as { directionLabels?: Labels };
    const timetable = await readSaved<SignTimetable>(`${slug}-timetable.json`);
    if (args.includes('--write')) {
      const file = await readSaved<GeoJSON.FeatureCollection>(`${slug}.json`);
      const before = Object.keys(config.directionLabels ?? {}).length;
      config.directionLabels = { ...config.directionLabels, ...routesToList(file.features, slug, signsByRoute(timetable)) } as Labels;
      writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
      console.log(`${slug}: ${before} routes listed before, ${Object.keys(config.directionLabels).length} now`);
    }
    const signed = mostSigned(timetable, SIGN_LISTED[slug]?.endWord);
    const problems = signMismatches(config.directionLabels ?? {}, signed);
    const unsigned = unsignedRoutes(config.directionLabels ?? {}, signed);
    if (unsigned.length) console.log(`${slug}: no signs in the timetable for ${unsigned.join(', ')}, so nothing to compare`);
    for (const p of problems) console.log(`${slug} ${p}`);
    console.log(`${slug}: ${Object.keys(config.directionLabels ?? {}).length} listed routes checked against their signs, ${problems.length} differ`);
    wrong += problems.length;
  }
  if (wrong) process.exit(1);
}

if (ranDirectly(import.meta.url)) await main();
