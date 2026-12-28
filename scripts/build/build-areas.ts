/**
 * Builds config/areas/<slug>.json: official metro areas for the /area/<slug> pages.
 *
 * Areas are US Census CBSAs (metropolitan and micropolitan, TIGERweb) and Statistics Canada
 * CMAs/CAs (2021 boundaries). Each public agency is placed by asking the official services which
 * area contains its center (else a few points inside its bbox). READ ONLY: public boundary
 * services only; nothing here touches R2. Run by hand, review the files, commit them:
 *
 *   npx tsx scripts/build/build-areas.ts
 *
 * Merges (MERGED_AREAS) fold neighbouring official areas into the region people mean, with an
 * optional note shown on the page. A one-agency area earns a page only if it is in large-metros.json.
 */
import '../../shared/count-reads.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { countryForRegion } from '../../shared/regionCountry';
import { hasMiddayService } from '../../shared/agencyPages';
import { getJson as fetchJson } from './build-area-boundaries';
import { areaSlug, mainCities, type AreaConfig, type AreaType, MERGED_AREAS, isLargeMetro } from '../../shared/areas';

const TIGER_MSA = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/CBSA/MapServer/3/query';
const TIGER_MICRO = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/CBSA/MapServer/4/query';
const STATCAN = 'https://geo.statcan.gc.ca/geo_wa/rest/services/2021/Cartographic_boundary_files/MapServer/6/query';

interface Hit { type: AreaType; id: string; officialName: string; country: 'United States' | 'Canada' }
type Catalog = { agencies: Array<{ slug: string; region?: string; center?: [number, number]; bbox?: [number, number, number, number]; cities?: string[] }> };

// This script's own retry count (8) and error text (the service's error, then the URL).
const getJson = (url: string) => fetchJson(url, 8, (error, at) => JSON.stringify(error) + ' ' + at);

function qs(base: string, params: Record<string, string>): string {
  return `${base}?${new URLSearchParams({ f: 'json', outFields: '*', ...params })}`;
}

async function areaAt(lat: number, lon: number, country: string | null): Promise<Hit | null> {
  const point = { geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'false' };
  if (country === 'Canada') {
    const f = (await getJson(qs(STATCAN, point))).features?.[0]?.attributes;
    return f ? { type: f.CMATYPE === 'B' ? 'CMA' : 'CA', id: `ca-${f.CMAUID}`, officialName: f.CMANAME, country: 'Canada' } : null;
  }
  if (country === 'United States') {
    const msa = (await getJson(qs(TIGER_MSA, point))).features?.[0]?.attributes;
    const f = msa ?? (await getJson(qs(TIGER_MICRO, point))).features?.[0]?.attributes;
    return f ? { type: msa ? 'MSA' : 'MicroSA', id: `us-${f.GEOID}`, officialName: String(f.BASENAME), country: 'United States' } : null;
  }
  return null;
}

async function extentOf(hit: Hit): Promise<[number, number, number, number] | null> {
  const where = hit.id.startsWith('ca-') ? `CMAUID='${hit.id.slice(3)}'` : `GEOID='${hit.id.slice(3)}'`;
  const url = qs(hit.id.startsWith('ca-') ? STATCAN : hit.type === 'MSA' ? TIGER_MSA : TIGER_MICRO, { where, returnExtentOnly: 'true', outSR: '4326' });
  const e = (await getJson(url)).extent;
  return e ? [e.ymin, e.xmin, e.ymax, e.xmax] : null;
}

/** shared/data/agency-area-slugs.json: which paged area each agency belongs to, small enough for the map bundle. */
function writeAgencyAreaMap(areas: AreaConfig[]) {
  const map: Record<string, [string, string]> = {};
  for (const a of areas.filter(x => x.page)) for (const s of a.agencies) map[s] = [a.slug, a.name];
  writeFileSync('shared/data/agency-area-slugs.json', JSON.stringify(Object.fromEntries(Object.entries(map).sort(([x], [y]) => x.localeCompare(y)))) + '\n');
}

/** shared/data/area-index.json: each area's name, cities, agencies and bounds, for the map's ?area=<slug> link and area search. */
function writeAreaIndex(areas: AreaConfig[]) {
  const index = Object.fromEntries([...areas].sort((x, y) => x.slug.localeCompare(y.slug))
    .map(a => [a.slug, { name: a.name, cities: a.cities, page: a.page, agencies: a.agencies, bbox: a.bbox.map(n => Math.round(n * 1000) / 1000) }]));
  writeFileSync('shared/data/area-index.json', JSON.stringify(index) + '\n');
}

/** Slugs of the agencies an area page counts (regular midday service), from the committed summaries; none when there are none. */
function pagedAgencySlugs(): Set<string> {
  if (!existsSync('shared/data/agency-pages.json')) return new Set();
  return new Set((JSON.parse(readFileSync('shared/data/agency-pages.json', 'utf8')).agencies as Array<{ slug: string; routes: Array<{ midday: number | null }> }>)
    .filter(hasMiddayService).map(a => a.slug));
}

/**
 * Sets largeMetro and page: a page for every metro (MSA or CMA) with 2+ agencies that have pages, or one such agency in a
 * large metro (large-metros.json). Micropolitan areas and census agglomerations never get one.
 */
function scoreArea(a: AreaConfig, summaries: ReadonlySet<string>): void {
  a.largeMetro = isLargeMetro(a);
  const withPages = a.agencies.filter(s => summaries.has(s)).length;
  a.page = (a.type === 'MSA' || a.type === 'CMA') && (withPages >= 2 || (withPages === 1 && a.largeMetro));
}

/** --rescore: recompute largeMetro and page from the committed area files and agency summaries (no network). */
function rescore() {
  const summaries = pagedAgencySlugs();
  let pages = 0;
  const all: AreaConfig[] = [];
  for (const f of readdirSync('config/areas').filter(n => n.endsWith('.json') && !n.startsWith('_'))) {
    const a = JSON.parse(readFileSync(`config/areas/${f}`, 'utf8')) as AreaConfig;
    scoreArea(a, summaries);
    if (a.page) pages++;
    all.push(a);
    writeFileSync(`config/areas/${f}`, JSON.stringify(a, null, 2) + '\n');
  }
  writeAgencyAreaMap(all);
  writeAreaIndex(all);
  console.log(`rescored: ${pages} pages`);
}

async function main() {
  if (process.argv.includes('--rescore')) return rescore();
  const catalog = JSON.parse(readFileSync('public/data/catalog-public.json', 'utf8')) as Catalog;
  const summaries = pagedAgencySlugs();

  const placed = new Map<string, Hit>();
  const unassigned: Array<{ slug: string; reason: string }> = [];
  const queue = [...catalog.agencies];
  async function worker() {
    for (let a = queue.shift(); a; a = queue.shift()) {
      // Some configs have no region; the first city's state or province ("Redondo Beach, California") stands in.
      const country = countryForRegion(a.region) ?? countryForRegion(a.cities?.[0]?.split(',').pop()?.trim());
      if (!a.center || !country) { unassigned.push({ slug: a.slug, reason: !a.center ? 'no center' : `no country for region ${a.region ?? '(none)'}` }); continue; }
      const [lat, lon] = a.center;
      const probes: Array<[number, number]> = [[lat, lon]];
      if (a.bbox) {
        const [s, w, n, e] = a.bbox;
        probes.push([s + (n - s) * 0.5, w + (e - w) * 0.25], [s + (n - s) * 0.5, w + (e - w) * 0.75], [s + (n - s) * 0.25, w + (e - w) * 0.5], [s + (n - s) * 0.75, w + (e - w) * 0.5]);
      }
      let hit: Hit | null = null;
      for (const [la, lo] of probes) { hit = await areaAt(la, lo, country); if (hit) break; }
      if (hit) placed.set(a.slug, hit); else unassigned.push({ slug: a.slug, reason: 'outside every official metro or census area' });
    }
  }
  await Promise.all([worker(), worker()]);

  // Group agencies by official area, then fold merges.
  const groups = new Map<string, { hit: Hit; agencies: string[] }>();
  for (const [slug, hit] of placed) {
    const g = groups.get(hit.id) ?? { hit, agencies: [] };
    g.agencies.push(slug);
    groups.set(hit.id, g);
  }
  const mergedInto = new Map<string, string>();
  for (const m of MERGED_AREAS) {
    const members = [...groups.values()].filter(g => m.members.includes(g.hit.officialName) && g.hit.country === m.country);
    if (members.length < 2) continue;
    const head = members.find(g => g.hit.officialName === m.members[0]) ?? members[0];
    for (const g of members) if (g !== head) { head.agencies.push(...g.agencies); mergedInto.set(g.hit.id, head.hit.id); groups.delete(g.hit.id); }
  }

  const areas: AreaConfig[] = [];
  for (const g of groups.values()) {
    const merge = MERGED_AREAS.find(m => m.members[0] === g.hit.officialName && m.country === g.hit.country);
    const parts = merge ? merge.members.map(name => [...placed.values()].find(h => h.officialName === name)).filter(Boolean) as Hit[] : [g.hit];
    const extents = (await Promise.all(parts.map(extentOf))).filter(Boolean) as Array<[number, number, number, number]>;
    const bbox: [number, number, number, number] = extents.length
      ? [Math.min(...extents.map(e => e[0])), Math.min(...extents.map(e => e[1])), Math.max(...extents.map(e => e[2])), Math.max(...extents.map(e => e[3]))]
      : [0, 0, 0, 0];
    const cities = merge ? merge.members.flatMap(n => mainCities(n)) : mainCities(g.hit.officialName);
    areas.push({
      slug: '',
      name: merge?.name ?? mainCities(g.hit.officialName)[0],
      type: g.hit.type,
      officialName: parts.map(p => p.officialName).join(' + '),
      country: g.hit.country,
      cities,
      bbox,
      center: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2],
      largeMetro: false,
      agencies: g.agencies.sort(),
      page: false,
      ...(merge?.note ? { note: merge.note } : {}),
    });
  }

  // Slugs: the plain name; when two areas share one, the country code, or the state codes of the
  // official name when both are in the same country ("bloomington-in", "bloomington-il").
  const byName = new Map<string, AreaConfig[]>();
  for (const a of areas) byName.set(areaSlug(a.name), [...(byName.get(areaSlug(a.name)) ?? []), a]);
  for (const [base, group] of byName) {
    for (const a of group) {
      if (group.length === 1) { a.slug = base; continue; }
      const sameCountry = group.filter(g => g.country === a.country).length > 1;
      const states = a.officialName.split(',')[1]?.trim().toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
      a.slug = sameCountry && states ? `${base}-${states}` : `${base}-${a.country === 'Canada' ? 'ca' : 'us'}`;
    }
  }
  if (new Set(areas.map(a => a.slug)).size !== areas.length) throw new Error('Duplicate area slugs');

  for (const a of areas) scoreArea(a, summaries);

  mkdirSync('config/areas', { recursive: true });
  for (const f of readdirSync('config/areas')) rmSync(`config/areas/${f}`);
  for (const a of areas.sort((x, y) => x.slug.localeCompare(y.slug))) writeFileSync(`config/areas/${a.slug}.json`, JSON.stringify(a, null, 2) + '\n');
  writeFileSync('config/areas/_unassigned.json', JSON.stringify(unassigned.sort((x, y) => x.slug.localeCompare(y.slug)), null, 2) + '\n');
  writeAgencyAreaMap(areas);
  writeAreaIndex(areas);
  const paged = areas.filter(a => a.page);
  console.log(`areas: ${areas.length} (pages: ${paged.length}); agencies assigned: ${placed.size}; unassigned: ${unassigned.length}`);
}

await main();
