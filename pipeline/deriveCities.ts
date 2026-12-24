import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EARTH_RADIUS_KM } from '../shared/rules/limits.js';
import { inAreaBoundary } from '../shared/areaBoundaries.js';

export interface GazetteerPlace {
  name: string;
  lat: number;
  lon: number;
  country: string;
  region: string;
}

let cachedPlaces: GazetteerPlace[] | null = null;

function loadPlaces(): GazetteerPlace[] {
  if (cachedPlaces) return cachedPlaces;
  const path = resolve(import.meta.dirname, '../shared/data/na-places.json');
  const rows = JSON.parse(readFileSync(path, 'utf8')) as [string, number, number, string, string, number][];
  cachedPlaces = rows.map(([name, lat, lon, country, region]) => ({ name, lat, lon, country, region }));
  return cachedPlaces;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = EARTH_RADIUS_KM;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const MAX_MATCH_KM = 40;

/** Nearest gazetteer city (population >= 50,000) to a coordinate, or null if none within MAX_MATCH_KM. */
export function nearestCity(lat: number, lon: number): GazetteerPlace | null {
  const places = loadPlaces();
  let best: GazetteerPlace | null = null;
  let bestD = Infinity;
  for (const p of places) {
    // Cheap bounding-box pre-filter before the real (trig-heavy) distance calc.
    if (Math.abs(p.lat - lat) > 0.6 || Math.abs(p.lon - lon) > 0.8) continue;
    const d = haversineKm(lat, lon, p.lat, p.lon);
    if (d < bestD) { bestD = d; best = p; }
  }
  return bestD <= MAX_MATCH_KM ? best : null;
}

/**
 * Derive the cities an agency serves from its stop coordinates: nearest gazetteer
 * city per stop, ranked by stop count, top `limit` returned as "City, Region".
 * Stops with no gazetteer city within range are ignored (small/rural agencies may
 * return an empty list — that's expected, not an error).
 */
export function deriveCitiesFromStops(
  stops: Array<{ lat: number; lon: number }>,
  limit = 10,
): string[] {
  const counts = new Map<string, number>();
  for (const s of stops) {
    const c = nearestCity(s.lat, s.lon);
    if (!c) continue;
    const key = c.region ? `${c.name}, ${c.region}` : c.name;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name]) => name);
}

/**
 * CIV-5354: an official city boundary (US Census place, StatCan census subdivision, or a New York borough), with its
 * cleaned "City, Region" name (shared/placeNames cleanPlaceName). Polygons are GeoJSON rings: [outer, ...holes].
 */
export interface CityBoundary {
  name: string;
  polygons: Array<Array<Array<[number, number]>>>;
}

/** CIV-5354: a city must hold at least this share of the agency's stops inside any boundary to be listed. */
export const CITY_MIN_STOP_SHARE = 0.05;

/**
 * CIV-5354 (Atlas-Internal#1668): the cities an agency serves, by its stops inside each city's official boundary,
 * most stops first, leaving out any city with under CITY_MIN_STOP_SHARE of the stops that fall inside a boundary (a
 * neighbour that only holds a terminal). Empty when no stop is inside any boundary; the caller then falls back.
 * Replaces the nearest-50k-city count, which named Shoreline for Community Transit and Etobicoke for Brampton.
 */
export function rankCitiesInBoundaries(
  stops: ReadonlyArray<{ lat: number; lon: number }>,
  boundaries: readonly CityBoundary[],
  limit = 10,
  minShare = CITY_MIN_STOP_SHARE,
): string[] {
  // The shared point-in-polygon test (shared/areaBoundaries), with each boundary's box for a quick reject.
  const areas = boundaries.map(b => {
    let minLat = Infinity, minLon = Infinity, maxLat = -Infinity, maxLon = -Infinity;
    for (const poly of b.polygons) for (const [lon, lat] of poly[0] ?? []) {
      minLat = Math.min(minLat, lat); minLon = Math.min(minLon, lon); maxLat = Math.max(maxLat, lat); maxLon = Math.max(maxLon, lon);
    }
    return { name: b.name, area: { bbox: [minLat, minLon, maxLat, maxLon] as [number, number, number, number], polygons: b.polygons } };
  });
  const counts = new Map<string, number>();
  let inside = 0;
  for (const { lat, lon } of stops) {
    const hit = areas.find(({ area }) => inAreaBoundary(lon, lat, area));
    if (!hit) continue;
    inside++;
    counts.set(hit.name, (counts.get(hit.name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, n]) => n / inside >= minShare)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name]) => name);
}

/**
 * CIV-5354: an agency's city list, in the fallback order: the boundary ranking where Atlas has boundaries for its
 * stops (US and Canada), else the nearest-gazetteer count (deriveCitiesFromStops), else the list it already has
 * (hand-set, as the French agencies are). displayArea and the region are the label's own fallbacks (CIV-5338), not
 * the city list's.
 */
export function citiesForAgency(
  stops: ReadonlyArray<{ lat: number; lon: number }>,
  boundaries: readonly CityBoundary[],
  current: readonly string[] = [],
): { cities: string[]; source: 'boundaries' | 'nearest' | 'kept' | 'none' } {
  const inBoundaries = rankCitiesInBoundaries(stops, boundaries);
  // CIV-6403: the ranking sets only the lead and the order. Search reads the whole list, so every other place the stops
  // serve follows it: any boundary holding a stop (under the 5% floor too: Shoreline for King County Metro) and every
  // nearest-gazetteer place, which names neighbourhoods a boundary folds into its city (Etobicoke and Woburn in Toronto).
  const nearest = deriveCitiesFromStops([...stops], Infinity);
  const served = [...rankCitiesInBoundaries(stops, boundaries, Infinity, 0), ...nearest];
  if (inBoundaries.length) return { cities: [...new Set([...inBoundaries, ...served])], source: 'boundaries' };
  if (nearest.length) return { cities: nearest, source: 'nearest' };
  return current.length ? { cities: [...current], source: 'kept' } : { cities: [], source: 'none' };
}
