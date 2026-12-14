/**
 * CIV-5354: the official city boundaries around an agency's stops, for rankCitiesInBoundaries (pipeline/deriveCities.ts).
 * Read-only queries, by the agency's bounding box, to two public map services:
 *   - US: the Census Bureau's TIGERweb (incorporated places and census-designated places; New York City split into its
 *     five boroughs by county subdivision, shared/placeNames NYC_BOROUGHS).
 *   - Canada: Statistics Canada's 2021 census subdivisions (its zip downloads refuse scripts; the map service serves them).
 * Elsewhere both return nothing, and the city list falls back (citiesForAgency). Answers are cached on disk by box, so a
 * rerun reads no service twice. Names go through cleanPlaceName.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanPlaceName, NYC_BOROUGHS, NYC_PLACE } from '../shared/placeNames.js';
import type { CityBoundary } from './deriveCities.js';

const TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Places_CouSub_ConCity_SubMCD/MapServer';
const TIGER_LAYERS = { incorporated: 4, cdp: 5, countySubdivision: 1 } as const;
const STATCAN_CSD = 'https://geo.statcan.gc.ca/geo_wa/rest/services/2021/Cartographic_boundary_files/MapServer/9';
/** Simplification the services apply (degrees, about 50 m): fine for counting stops, small to cache. */
const SIMPLIFY_DEG = 0.0005;

export const US_STATE_BY_FIPS: Readonly<Record<string, string>> = {
  '01': 'Alabama', '02': 'Alaska', '04': 'Arizona', '05': 'Arkansas', '06': 'California', '08': 'Colorado', '09': 'Connecticut',
  '10': 'Delaware', '11': 'District of Columbia', '12': 'Florida', '13': 'Georgia', '15': 'Hawaii', '16': 'Idaho', '17': 'Illinois',
  '18': 'Indiana', '19': 'Iowa', '20': 'Kansas', '21': 'Kentucky', '22': 'Louisiana', '23': 'Maine', '24': 'Maryland',
  '25': 'Massachusetts', '26': 'Michigan', '27': 'Minnesota', '28': 'Mississippi', '29': 'Missouri', '30': 'Montana',
  '31': 'Nebraska', '32': 'Nevada', '33': 'New Hampshire', '34': 'New Jersey', '35': 'New Mexico', '36': 'New York',
  '37': 'North Carolina', '38': 'North Dakota', '39': 'Ohio', '40': 'Oklahoma', '41': 'Oregon', '42': 'Pennsylvania',
  '44': 'Rhode Island', '45': 'South Carolina', '46': 'South Dakota', '47': 'Tennessee', '48': 'Texas', '49': 'Utah',
  '50': 'Vermont', '51': 'Virginia', '53': 'Washington', '54': 'West Virginia', '55': 'Wisconsin', '56': 'Wyoming',
  '72': 'Puerto Rico',
};

export const CA_PROVINCE_BY_PRUID: Readonly<Record<string, string>> = {
  '10': 'Newfoundland and Labrador', '11': 'Prince Edward Island', '12': 'Nova Scotia', '13': 'New Brunswick', '24': 'Quebec',
  '35': 'Ontario', '46': 'Manitoba', '47': 'Saskatchewan', '48': 'Alberta', '59': 'British Columbia', '60': 'Yukon',
  '61': 'Northwest Territories', '62': 'Nunavut',
};

type Geometry = { type: 'Polygon'; coordinates: Array<Array<[number, number]>> } | { type: 'MultiPolygon'; coordinates: Array<Array<Array<[number, number]>>> };
interface Feature { properties: Record<string, unknown>; geometry: Geometry | null }

export type Bbox = [west: number, south: number, east: number, north: number];

const polygonsOf = (g: Geometry | null): CityBoundary['polygons'] => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

/** CIV-5354: the boundary records a service returned, named and cleaned. Exported for the tests. */
export function usBoundaries(places: readonly Feature[], boroughs: readonly Feature[]): CityBoundary[] {
  const out: CityBoundary[] = [];
  for (const f of places) {
    const region = US_STATE_BY_FIPS[String(f.properties.STATE ?? '')] ?? '';
    const name = cleanPlaceName(String(f.properties.BASENAME ?? f.properties.NAME ?? ''), region);
    // New York City is named by borough instead (the county subdivisions below).
    if (name === NYC_PLACE && boroughs.length) continue;
    if (name) out.push({ name, polygons: polygonsOf(f.geometry) });
  }
  for (const f of boroughs) {
    const borough = NYC_BOROUGHS[String(f.properties.BASENAME ?? '')];
    if (borough) out.push({ name: borough, polygons: polygonsOf(f.geometry) });
  }
  return out;
}

export function canadaBoundaries(subdivisions: readonly Feature[]): CityBoundary[] {
  return subdivisions.flatMap(f => {
    const region = CA_PROVINCE_BY_PRUID[String(f.properties.PRUID ?? '')] ?? '';
    const name = cleanPlaceName(String(f.properties.CSDNAME ?? ''), region);
    return name ? [{ name, polygons: polygonsOf(f.geometry) }] : [];
  });
}

async function query(layerUrl: string, bbox: Bbox, outFields: string, where = '1=1'): Promise<Feature[]> {
  const features: Feature[] = [];
  for (let offset = 0; ; ) {
    const params = new URLSearchParams({
      where, geometry: bbox.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      outFields, returnGeometry: 'true', outSR: '4326', maxAllowableOffset: String(SIMPLIFY_DEG), resultOffset: String(offset), f: 'geojson',
    });
    const res = await fetch(`${layerUrl}/query?${params}`, { headers: { 'User-Agent': 'atlas-city-boundaries' } });
    if (!res.ok) throw new Error(`${layerUrl}: HTTP ${res.status}`);
    const body = await res.json() as { features?: Feature[]; exceededTransferLimit?: boolean; properties?: { exceededTransferLimit?: boolean } };
    const page = body.features ?? [];
    features.push(...page);
    if (!page.length || !(body.exceededTransferLimit || body.properties?.exceededTransferLimit)) return features;
    offset += page.length;
  }
}

/**
 * CIV-5354: every official city boundary that meets the box, US and Canada. Cached in cacheDir by box (rounded to
 * 0.01 degrees), so the backfill reads each agency's services once.
 */
export async function fetchCityBoundaries(bbox: Bbox, cacheDir = resolve('tmp/city-boundaries')): Promise<CityBoundary[]> {
  const box = bbox.map(v => Math.round(v * 100) / 100) as Bbox;
  const file = resolve(cacheDir, `${box.join('_')}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as CityBoundary[];
  const [incorporated, cdps, subdivisions] = await Promise.all([
    query(`${TIGER}/${TIGER_LAYERS.incorporated}`, box, 'BASENAME,NAME,STATE'),
    query(`${TIGER}/${TIGER_LAYERS.cdp}`, box, 'BASENAME,NAME,STATE'),
    query(STATCAN_CSD, box, 'CSDNAME,PRUID'),
  ]);
  const places = [...incorporated, ...cdps];
  const hasNyc = places.some(f => String(f.properties.STATE) === '36' && String(f.properties.BASENAME) === 'New York');
  // The five boroughs are New York State's county subdivisions in New York City's five counties.
  const boroughs = hasNyc
    ? await query(`${TIGER}/${TIGER_LAYERS.countySubdivision}`, box, 'BASENAME,STATE,COUNTY', "STATE='36' AND COUNTY IN ('005','047','061','081','085')")
    : [];
  const out = [...usBoundaries(places, boroughs), ...canadaBoundaries(subdivisions)];
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(file, JSON.stringify(out));
  return out;
}
