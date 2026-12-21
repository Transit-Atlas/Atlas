import type { ShapeProperties } from '../hooks/useAgencyData';
import type { ViewportBounds } from '../hooks/useIntervalStats';
import { viewportCenter, type AgencySearchGroup } from './agencySearch';
import { buildRouteFacts, labelShortNameOf, type RouteLabel } from '../../shared/routeFacts';
import { ROUTE_TEXT_MATCH_MAX, routeTextMatchRank, stripLeadingZeros } from '../../shared/routeMatch';
import { compareRouteNumber, compareSearchRelevance, compareText } from './sortCompare';
import { compactRouteNumber, saintFold, searchFold } from '../../shared/searchFold';
import type { SearchRoutesFile, SearchStopsFile } from '../../shared/searchIndex';
import { metresBetween } from '../../shared/geoDistance';
import { localDateIn } from '../../shared/onDemandAvailability';
import { splitRouteKey } from '../../shared/routeKey';

export interface RouteSearchResult {
  key: string;
  routeShortName: string | null;
  /** What the row shows (route facts' label, CIV-984); routeShortName is only the route's identity. */
  label: RouteLabel;
  routeLongName: string | null;
  agencyName?: string;
  inView: boolean;
  distanceM: number;
  matchRank: number;
  routeType?: number;
  /** Set when this row stands in for a collapsed lettered-variant family (1/1A/1B/1C). */
  variantCount?: number;
  /** CIV-6292: the route is out for a break and runs again from this day (YYYY-MM-DD). It has no card, so it opens its agency's. */
  backOn?: string;
}

export interface SplitSearchResults<T> {
  inView: T[];
  elsewhere: T[];
}

/** Geometry bbox cache — search sorts by distance and must not re-walk every LineString on each keystroke. */
const featureBboxCache = new WeakMap<GeoJSON.Feature, [number, number, number, number]>();

/** Bounding box [minLon, minLat, maxLon, maxLat] for viewport culling, cached per feature. Handles Point / LineString / MultiLineString. */
export function featureBbox(f: GeoJSON.Feature): [number, number, number, number] {
  const cached = featureBboxCache.get(f);
  if (cached) return cached;
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  const g = f.geometry;
  if (!g) {
    const empty: [number, number, number, number] = [0, 0, 0, 0];
    featureBboxCache.set(f, empty);
    return empty;
  }
  const absorb = (lon: number, lat: number) => {
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  };
  if (g.type === 'Point') {
    absorb(g.coordinates[0], g.coordinates[1]);
  } else if (g.type === 'LineString') {
    for (const [lon, lat] of g.coordinates) absorb(lon, lat);
  } else if (g.type === 'MultiLineString') {
    for (const line of g.coordinates) {
      for (const [lon, lat] of line) absorb(lon, lat);
    }
  }
  const bbox: [number, number, number, number] = [minLon, minLat, maxLon, maxLat];
  featureBboxCache.set(f, bbox);
  return bbox;
}

/** Whether a [minLon, minLat, maxLon, maxLat] box meets the viewport (touching counts). */
export function lonLatBboxInViewport([minLon, minLat, maxLon, maxLat]: readonly [number, number, number, number], bounds: ViewportBounds): boolean {
  return maxLon >= bounds.w && minLon <= bounds.e && maxLat >= bounds.s && minLat <= bounds.n;
}

/** Fast viewport test: bbox intersection only (O(1) after first bbox compute). */
export function featureInViewport(f: GeoJSON.Feature, bounds: ViewportBounds): boolean {
  return lonLatBboxInViewport(featureBbox(f), bounds);
}

function featureDistanceM(f: GeoJSON.Feature, bounds: ViewportBounds | null): number {
  if (!bounds) return Infinity;
  const [minLon, minLat, maxLon, maxLat] = featureBbox(f);
  const [vLat, vLon] = viewportCenter(bounds);
  const lat = (minLat + maxLat) / 2;
  const lon = (minLon + maxLon) / 2;
  return metresBetween({ lat, lon }, { lat: vLat, lon: vLon });
}


/** True when the query looks like a route number/code rather than an agency name. */
export function isRoutePrimaryQuery(query: string): boolean {
  const q = query.trim();
  if (!q) return false;
  if (/^\d/.test(q)) return true;
  // Short alphanumeric codes need a digit (e.g. 6X) — pure letters like "ttc" are agency slugs.
  if (q.length <= 6 && /\d/.test(q) && /^[a-z0-9]+$/i.test(q)) return true;
  return false;
}

/** Exact agency slug or display name — user is searching for the agency, not every route. */
export function isStrongAgencyQuery(query: string, agencies: AgencySearchGroup[]): boolean {
  const q = searchFold(query);
  if (!q || agencies.length === 0) return false;
  return agencies.some(a => [a.slug, a.name, ...(a.fullNames ?? [])].some(name => searchFold(name) === q));
}

/** Most route hits are only because the agency slug matched, not the route fields. */
function routesAreMostlyAgencySlugMatches(routes: RouteSearchResult[]): boolean {
  if (routes.length < 8) return false;
  const slugOnly = routes.filter(r => r.matchRank >= 7).length;
  return slugOnly / routes.length >= 0.75;
}

/** Query names a city that's an agency's actual primary service area (cities[0]) — not just
 *  an incidental match somewhere in its city list. This is what makes "los ang" mean LA Metro
 *  rather than any stop or route that happens to have "Los Angeles" in its name (#203). */
function matchesAgencyPrimaryCity(query: string, agencies: AgencySearchGroup[]): boolean {
  const q = searchFold(query);
  if (!q) return false;
  return agencies.some(a => searchFold(a.cities?.[0] ?? '').includes(q));
}

/** Agency should lead the list and implicit slug-only route matches should be hidden. */
export function prefersAgencySearchResults(
  query: string,
  routes: RouteSearchResult[],
  agencies: AgencySearchGroup[],
): boolean {
  if (agencies.length === 0) return false;
  if (isStrongAgencyQuery(query, agencies)) return true;
  if (agencies.length === 1 && routesAreMostlyAgencySlugMatches(routes)) return true;
  if (matchesAgencyPrimaryCity(query, agencies)) return true;
  return false;
}

/** Drop routes that only matched via agency slug when the query is agency-primary. */
export function filterRouteResultsForDisplay(
  query: string,
  routes: RouteSearchResult[],
  agencies: AgencySearchGroup[],
): RouteSearchResult[] {
  if (!prefersAgencySearchResults(query, routes, agencies)) return routes;
  return routes.filter(r => r.matchRank < 7);
}

/** Max route rows in the search dropdown — list stays scannable; map still highlights all matches. */
export const SEARCH_ROUTE_DISPLAY_LIMIT = 10;
/** Max stop rows in the search dropdown, beside the route and agency caps (CIV-3878: was declared inside SidebarControls). */
export const SEARCH_STOP_DISPLAY_LIMIT = 10;

export interface RouteSearchDisplay {
  routes: RouteSearchResult[];
  totalMatches: number;
  truncated: boolean;
}

const VARIANT_SUFFIX_RE = /^(\d{1,3})([A-Z])$/;

/** Collapse lettered variant families (1/1A/1B/1C) into one row — they're one route.
 *  A query that exactly names a variant (e.g. "1b") keeps that variant's row. */
export function collapseVariantFamilies(
  routes: RouteSearchResult[],
  query: string,
): RouteSearchResult[] {
  const compactFolded = (t: string) => stripLeadingZeros(compactRouteNumber(t));
  const qNorm = compactFolded(query);
  const groups = new Map<string, RouteSearchResult[]>();
  const order: (RouteSearchResult | string)[] = [];

  for (const r of routes) {
    // A stopped route is never folded into a running family: its row says when it's back.
    if (r.backOn) { order.push(r); continue; }
    const sn = (r.routeShortName ?? '').toUpperCase();
    const slug = r.key.split('::')[0];
    const m = sn.match(VARIANT_SUFFIX_RE);
    const base = m ? m[1] : (/^\d{1,3}$/.test(sn) ? sn : null);
    if (!base) { order.push(r); continue; }
    const gk = `${slug}::${base}`;
    if (!groups.has(gk)) { groups.set(gk, []); order.push(gk); }
    groups.get(gk)!.push(r);
  }

  const out: RouteSearchResult[] = [];
  for (const item of order) {
    if (typeof item !== 'string') { out.push(item); continue; }
    const members = groups.get(item)!;
    const hasLettered = members.some(r => VARIANT_SUFFIX_RE.test((r.routeShortName ?? '').toUpperCase()));
    if (members.length < 2 || !hasLettered) { out.push(...members); continue; }
    const exact = members.find(r => compactFolded(r.routeShortName ?? '') === qNorm);
    // Typing a specific lettered variant ("1b") keeps that row alone; an exact
    // base match ("1") still represents — and badges — the whole family.
    if (exact && VARIANT_SUFFIX_RE.test((exact.routeShortName ?? '').toUpperCase())) {
      out.push(exact);
      continue;
    }
    const base = item.split('::')[1];
    const rep = exact
      ?? members.find(r => (r.routeShortName ?? '').toUpperCase() === base)
      ?? [...members].sort((a, b) => a.matchRank - b.matchRank || a.distanceM - b.distanceM)[0];
    out.push({ ...rep, variantCount: members.length });
  }
  return out;
}

/** Agency-slug noise removal, family collapse, then cap (already sorted by relevance). */
export function prepareRouteResultsForDisplay(
  query: string,
  routes: RouteSearchResult[],
  agencies: AgencySearchGroup[],
  limit = SEARCH_ROUTE_DISPLAY_LIMIT,
): RouteSearchDisplay {
  const filtered = collapseVariantFamilies(filterRouteResultsForDisplay(query, routes, agencies), query);
  const totalMatches = filtered.length;
  const truncated = totalMatches > limit;
  return {
    routes: truncated ? filtered.slice(0, limit) : filtered,
    totalMatches,
    truncated,
  };
}

/** Lower rank = better match. */
export function routeQueryMatchRank(p: ShapeProperties, query: string): number {
  const q = searchFold(query);
  if (!q) return 99;
  // The route ID only counts where riders see it: as the route's number when it has no number or name (labelShortNameOf).
  // A hidden ID never matches: UTA 240's ID 34504 made it a result for "504" (#1183).
  const visibleId = labelShortNameOf(p) === p.routeId ? p.routeId ?? '' : '';
  const rank = routeTextMatchRank({ shortName: p.routeShortName, longName: p.routeLongName, visibleId }, query);
  if (rank <= ROUTE_TEXT_MATCH_MAX) return rank;
  const agencySlug = searchFold((p as { agencySlug?: string }).agencySlug ?? '');
  if (agencySlug.startsWith(q)) return 7;
  return 8;
}

export function matchesRouteQuery(p: ShapeProperties, query: string): boolean {
  const q = searchFold(query);
  if (!query.trim()) return true;
  if (!q) return false;
  if (routeQueryMatchRank(p, query) <= ROUTE_TEXT_MATCH_MAX) return true;
  const cIds = (p as { routeIds?: string[] }).routeIds;
  if (cIds?.some(r => searchFold(r).includes(q))) return true;
  const cNames = (p as { corridorShortNames?: string[] }).corridorShortNames;
  if (cNames?.some(n => searchFold(n).includes(q))) return true;
  const agencySlug = searchFold((p as { agencySlug?: string }).agencySlug ?? '');
  return agencySlug.startsWith(q);
}

export function searchRouteResults(
  features: GeoJSON.Feature[],
  query: string,
  bounds: ViewportBounds | null,
): RouteSearchResult[] {
  const q = searchFold(query);
  if (!q) return [];

  const byDisplay = new Map<string, {
    p: ShapeProperties;
    f: GeoJSON.Feature;
    inView: boolean;
    key: string;
    matchRank: number;
    distanceM: number;
  }>();

  for (const f of features) {
    if (!(f.properties as { routeId?: string }).routeId) continue;
    const p = f.properties as unknown as ShapeProperties;
    const facts = buildRouteFacts(p);
    if (!matchesRouteQuery(p, query)) continue;

    const displayKey = `${facts.agencySlug}::${facts.shortName}::${facts.longName ?? ''}`;
    const inView = bounds ? featureInViewport(f, bounds) : false;
    const distanceM = featureDistanceM(f, bounds);
    const matchRank = routeQueryMatchRank(p, query);
    const key = facts.key;
    const existing = byDisplay.get(displayKey);

    if (!existing) {
      byDisplay.set(displayKey, { p, f, inView, key, matchRank, distanceM });
    } else {
      const betterView = inView && !existing.inView;
      const betterRank = matchRank < existing.matchRank;
      const sameRankCloser = matchRank === existing.matchRank && distanceM < existing.distanceM;
      if (betterView || (inView === existing.inView && (betterRank || sameRankCloser))) {
        byDisplay.set(displayKey, { p, f, inView, key, matchRank, distanceM });
      }
    }
  }

  return [...byDisplay.values()]
    .map(({ p, inView, key, matchRank, distanceM }) => {
      const facts = buildRouteFacts(p);
      return {
        key,
        routeShortName: facts.shortName,
        label: facts.label,
        routeLongName: facts.longName,
        agencyName: facts.agencyName,
        routeType: (p as { routeType?: number }).routeType,
        inView,
        distanceM,
        matchRank,
      };
    })
    .sort(compareRouteResults);
}

function compareRouteResults(a: RouteSearchResult, b: RouteSearchResult): number {
  // A stopped route comes after the running ones that match as well (CIV-6292).
  if (a.inView === b.inView && a.matchRank === b.matchRank && !a.backOn !== !b.backOn) return a.backOn ? 1 : -1;
  return compareSearchRelevance(a, b, (x, y) =>
    compareRouteNumber(x.routeShortName, y.routeShortName, x.routeLongName, y.routeLongName)
    || compareText(x.agencyName, y.agencyName));
}

function compareStopResults(a: StopSearchResult, b: StopSearchResult): number {
  return compareSearchRelevance(a, b, (x, y) => compareText(x.stopName, y.stopName));
}

export function splitByViewport<T extends { inView: boolean }>(items: T[]): SplitSearchResults<T> {
  const inView: T[] = [];
  const elsewhere: T[] = [];
  for (const item of items) {
    if (item.inView) inView.push(item);
    else elsewhere.push(item);
  }
  return { inView, elsewhere };
}

export function splitAgencyGroups(groups: AgencySearchGroup[]): SplitSearchResults<AgencySearchGroup> {
  return splitByViewport(groups);
}

export function splitRouteResults(routes: RouteSearchResult[]): SplitSearchResults<RouteSearchResult> {
  return splitByViewport(routes);
}

/** Routes before agencies on the frequency map when route-like or routes are the stronger match. */
export function routesBeforeAgencies(
  query: string,
  routes: RouteSearchResult[],
  agencies: AgencySearchGroup[],
): boolean {
  if (routes.length === 0) return false;
  if (agencies.length === 0) return true;
  if (prefersAgencySearchResults(query, routes, agencies)) return false;
  if (isRoutePrimaryQuery(query)) return true;
  const routeInView = routes.some(r => r.inView);
  const agencyInView = agencies.some(a => a.inView);
  if (routeInView && !agencyInView) return true;
  if (agencyInView && !routeInView) return false;
  return routes.length <= agencies.length;
}

export type SearchEnterAction =
  | { type: 'agency'; slug: string }
  | { type: 'route'; key: string }
  | { type: 'stop'; key: string };

/** Enter commits when the dropdown shows exactly one selectable row. */
export function resolveSearchEnterAction(
  displayAgencyGroups: AgencySearchGroup[],
  displayRouteResults: RouteSearchResult[],
  displayStopResults: StopSearchResult[] = [],
): SearchEnterAction | null {
  const agencyCount = displayAgencyGroups.length;
  const routeCount = displayRouteResults.length;
  const stopCount = displayStopResults.length;
  if (agencyCount + routeCount + stopCount !== 1) return null;
  if (agencyCount === 1) return { type: 'agency', slug: displayAgencyGroups[0].slug };
  if (routeCount === 1) {
    const { key, backOn } = displayRouteResults[0];
    return backOn ? { type: 'agency', slug: splitRouteKey(key).agencySlug } : { type: 'route', key };
  }
  return { type: 'stop', key: displayStopResults[0].key };
}

export interface StopSearchResult {
  key: string;
  stopId: string;
  stopName: string;
  stopCode: string | null;
  direction?: 'Northbound' | 'Southbound' | 'Eastbound' | 'Westbound' | null;
  agencyName?: string;
  agencySlug: string;
  routes: string[];
  lat: number;
  lon: number;
  inView: boolean;
  distanceM: number;
  matchRank: number;
}

export function matchesStopQuery(
  stopName: string,
  stopCode: string | null,
  query: string
): number | null {
  const q = searchFold(query);
  if (!q) return null;

  const name = searchFold(stopName);
  const code = searchFold(stopCode ?? '');

  if (code === q) return 0;
  if (code.startsWith(q)) return 1;
  if (name === q) return 2;
  if (name.startsWith(q)) return 3;
  if (name.includes(q)) return 4;
  // CIV-6427: "Saint-Denis" finds "St-Denis" and the other way round, at the same ranks; partial typing ("Sai") reads above.
  const sq = saintFold(q), sName = saintFold(name);
  if (sq !== q || sName !== name) {
    if (sName === sq) return 2;
    if (sName.startsWith(sq)) return 3;
    if (sName.includes(sq)) return 4;
  }

  return null;
}

export function searchStopResults(
  features: GeoJSON.Feature[],
  query: string,
  bounds: ViewportBounds | null,
  routeNamesMap: Map<string, string>,
): StopSearchResult[] {
  const q = searchFold(query);
  if (!q) return [];

  const rawResults: (StopSearchResult & { hubId?: string })[] = [];

  for (const f of features) {
    if (f.geometry.type !== 'Point') continue;
    const p = f.properties as any;
    if (!p.stopId) continue;

    const stopName = p.stopName || p.name || '';
    const stopCode = p.stopCode || null;
    const rank = matchesStopQuery(stopName, stopCode, q);
    if (rank === null) continue;

    // Convert routeIds to routeShortNames
    const rIds = (p.routeIds as string[]) || [];
    const routesSet = new Set<string>();
    for (const rid of rIds) {
      const rsn = routeNamesMap.get(`${p.agencySlug}::${rid}`);
      if (rsn) routesSet.add(rsn);
    }
    const routes = Array.from(routesSet).sort((a, b) => compareRouteNumber(a, b));

    const inView = bounds ? featureInViewport(f, bounds) : false;
    const distanceM = featureDistanceM(f, bounds);
    const [lon, lat] = f.geometry.coordinates;

    rawResults.push({
      key: `${p.agencySlug}::${p.stopId}`,
      stopId: p.stopId,
      stopName,
      stopCode,
      direction: p.direction || null,
      agencyName: p.agencyName || p.agencySlug,
      agencySlug: p.agencySlug,
      routes,
      lat,
      lon,
      inView,
      distanceM,
      matchRank: rank,
      hubId: p.hubId || undefined,
    });
  }

  // Group by hubId
  const groupedResults: StopSearchResult[] = [];
  const hubToBestIndex = new Map<string, number>();

  for (const res of rawResults) {
    if (!res.hubId) {
      groupedResults.push(res);
      continue;
    }

    const existingIndex = hubToBestIndex.get(res.hubId);
    if (existingIndex === undefined) {
      groupedResults.push(res);
      hubToBestIndex.set(res.hubId, groupedResults.length - 1);
    } else {
      const existing = groupedResults[existingIndex];

      // Combine routes
      const combinedRoutes = new Set([...existing.routes, ...res.routes]);
      existing.routes = Array.from(combinedRoutes).sort((a, b) => compareRouteNumber(a, b));

      // Promote the stop name/details if it is a better match or closer
      const shouldPromote =
        res.matchRank < existing.matchRank ||
        (res.matchRank === existing.matchRank && res.inView && !existing.inView) ||
        (res.matchRank === existing.matchRank && res.inView === existing.inView && res.distanceM < existing.distanceM);

      if (shouldPromote) {
        existing.key = res.key;
        existing.stopId = res.stopId;
        existing.stopName = res.stopName;
        existing.stopCode = res.stopCode;
        existing.direction = res.direction;
        existing.agencyName = res.agencyName || existing.agencyName;
        existing.agencySlug = res.agencySlug;
        existing.lat = res.lat;
        existing.lon = res.lon;
        existing.inView = res.inView;
        existing.distanceM = res.distanceM;
        existing.matchRank = res.matchRank;
      }
    }
  }

  return groupedResults.sort(compareStopResults);
}

export function splitStopResults(stops: StopSearchResult[]): SplitSearchResults<StopSearchResult> {
  return splitByViewport(stops);
}

/** Index rows kept per list: the dropdown shows ten, and "show more" a page of the nearest. */
const INDEX_RESULT_LIMIT = 200;

function pointResult(lat: number, lon: number, bounds: ViewportBounds | null): { inView: boolean; distanceM: number } {
  if (!bounds) return { inView: false, distanceM: Infinity };
  const [vLat, vLon] = viewportCenter(bounds);
  return {
    inView: lat >= bounds.s && lat <= bounds.n && lon >= bounds.w && lon <= bounds.e,
    distanceM: metresBetween({ lat, lon }, { lat: vLat, lon: vLon }),
  };
}

/**
 * Routes from the every-agency search index (CIV-1048) for agencies the map has not loaded. They
 * match on route names the way loaded routes do, but not on the agency slug alone (that is the
 * agency list's job), and rank by the distance from the view to the route's centre.
 */
export function searchIndexRouteResults(
  file: SearchRoutesFile,
  query: string,
  bounds: ViewportBounds | null,
  agencyNameOf: (slug: string) => string | null,
  /** Today (YYYY-MM-DD) where the agency is: a stopped route's row goes on the day it's back, whatever the data still says. */
  todayOf: (slug: string) => string = () => localDateIn(null),
): RouteSearchResult[] {
  const q = searchFold(query);
  if (!q) return [];
  const out: RouteSearchResult[] = [];
  for (const [agencyIndex, routeId, short, long, routeType, lat, lon, backOn] of [...file.routes.map(r => [...r, undefined] as const), ...file.stopped ?? []]) {
    const agencySlug = file.agencies[agencyIndex];
    const agencyName = agencyNameOf(agencySlug);
    if (!agencyName || (backOn && backOn <= todayOf(agencySlug))) continue;
    const p = {
      agencySlug, agencyName, routeId,
      routeShortName: short || undefined,
      routeLongName: long || undefined,
      routeType: routeType ?? undefined,
    } as unknown as ShapeProperties;
    const matchRank = routeQueryMatchRank(p, query);
    if (matchRank > 6) continue;
    const facts = buildRouteFacts(p);
    out.push({
      key: facts.key,
      routeShortName: facts.shortName,
      label: facts.label,
      routeLongName: facts.longName,
      agencyName: facts.agencyName,
      routeType: facts.routeType,
      matchRank,
      ...(backOn ? { backOn } : {}),
      ...pointResult(lat, lon, bounds),
    });
  }
  return out.sort(compareRouteResults).slice(0, INDEX_RESULT_LIMIT);
}

/**
 * Routes from a page's own route list (CIV-2001: Studio's search finds only the routes its page has), ranked and labelled
 * as the map's search ranks and labels them, so the shared results list shows them the same way.
 */
export function routeListResults(
  routes: ReadonlyArray<{ agencySlug: string; agencyName: string; route: string; longName?: string | null; routeType?: number | null }>,
  query: string,
): RouteSearchResult[] {
  if (!query.trim()) return [];
  const out: RouteSearchResult[] = [];
  for (const r of routes) {
    const p = {
      agencySlug: r.agencySlug, agencyName: r.agencyName, routeId: r.route,
      routeShortName: r.route, routeLongName: r.longName || undefined, routeType: r.routeType ?? undefined,
    } as unknown as ShapeProperties;
    const matchRank = routeQueryMatchRank(p, query);
    if (matchRank > 6) continue;
    const facts = buildRouteFacts(p);
    out.push({ key: facts.key, routeShortName: facts.shortName, label: facts.label, routeLongName: facts.longName, agencyName: facts.agencyName, routeType: facts.routeType, matchRank, inView: true, distanceM: 0 });
  }
  return out.sort(compareRouteResults).slice(0, INDEX_RESULT_LIMIT);
}

/** Stops from one split of the search index, for agencies the map has not loaded. */
export function searchIndexStopResults(
  file: SearchStopsFile,
  query: string,
  bounds: ViewportBounds | null,
  agencyNameOf: (slug: string) => string | null,
): StopSearchResult[] {
  const q = searchFold(query);
  if (!q) return [];
  const out: StopSearchResult[] = [];
  for (const [agencySlug, rows] of Object.entries(file)) {
    const agencyName = agencyNameOf(agencySlug);
    if (!agencyName) continue;
    for (const row of rows) {
      const stopName = String(row[0]);
      const matchRank = matchesStopQuery(stopName, null, q);
      if (matchRank === null) continue;
      for (let i = 1; i + 2 < row.length; i += 3) {
        const stopId = String(row[i]);
        const lat = Number(row[i + 1]);
        const lon = Number(row[i + 2]);
        out.push({
          key: `${agencySlug}::${stopId}`,
          stopId, stopName, stopCode: null, direction: null,
          agencyName, agencySlug, routes: [], lat, lon, matchRank,
          ...pointResult(lat, lon, bounds),
        });
      }
    }
  }
  return out.sort(compareStopResults).slice(0, INDEX_RESULT_LIMIT);
}

/** Loaded results plus index results for agencies not loaded, in one relevance order. Stopped routes are in the index alone, so they always stay. */
export function mergeRouteResults(loaded: RouteSearchResult[] | null, fromIndex: RouteSearchResult[], loadedSlugs: ReadonlySet<string>): RouteSearchResult[] | null {
  const extra = fromIndex.filter(r => r.backOn || !loadedSlugs.has(r.key.split('::')[0]));
  if (loaded === null) return null;
  return extra.length === 0 ? loaded : [...loaded, ...extra].sort(compareRouteResults);
}

export function mergeStopResults(loaded: StopSearchResult[] | null, fromIndex: StopSearchResult[], loadedSlugs: ReadonlySet<string>): StopSearchResult[] | null {
  const extra = fromIndex.filter(s => !loadedSlugs.has(s.agencySlug));
  if (loaded === null) return null;
  return extra.length === 0 ? loaded : [...loaded, ...extra].sort(compareStopResults);
}
