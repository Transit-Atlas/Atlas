import type { Agency } from '../App';
import type { DayType } from '../../shared/dayTypes';
import type { ViewportBounds } from '../hooks/useIntervalStats';
import { buildRouteKey, dedupeRouteKeysByDisplay, splitRouteKey } from '../../shared/routeKey';
import { compareAgencyName, compareRouteNumber } from './sortCompare';
import { routeLabels } from '../../shared/format';
import { agencyNames } from '../../shared/agencyName';
import { agencyGroupName, groupAgencies, groupHome } from '../../shared/agencyGroups';
import { labelShortNameOf, type RouteLabel } from '../../shared/routeFacts';
import { isInCardLayer } from './cardLayer';
import { lonLatBboxInViewport } from './searchResults';

export interface MapContextRoute {
  key: string;
  agencySlug: string;
  agencyName: string;
  /** The route's identity for sorting; never shown. */
  shortName: string;
  longName: string | null;
  routeType?: number;
  /** What the list shows (CIV-984): from the feed's names, the route ID only when the route has none. */
  label: RouteLabel;
  /** The slug of the list entry the route sits under when that entry is a parent agency's (its home feed). */
  groupSlug?: string;
}

export interface MapContextAgency {
  slug: string;
  name: string;
  /** The name as lists show it, with its place ("Toronto Transit Commission · Toronto"), from agencyNames(...).list. */
  display?: { primary: string; secondary?: string };
  routeCount: number;
  routes: MapContextRoute[];
  /** A parent agency's entry: the feeds it stands for (`slug` is its home feed, so picking it opens a real agency). */
  members?: string[];
}

export function isMapContextOutsideClick(panel: Node | null, target: EventTarget | null): boolean {
  if (isInCardLayer(target)) return false;
  return !(panel && target instanceof Node && panel.contains(target));
}

type MapContextFeature = GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>;

function buildMapContextAgencies(
  agencies: Agency[],
  routesByAgency: Map<string, Map<string, MapContextRoute>>,
): MapContextAgency[] {
  // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds in view are one row under its name, and a
  // route in two of its feeds (same name, mode and long name, as parentRoutes counts them) is listed once.
  const inView = [...routesByAgency.keys()].map(slug => agencies.find(item => item.slug === slug) ?? { slug, name: slug } as Agency);
  return groupAgencies(inView)
    .map(group => {
      const home = groupHome(group);
      const agency = agencies.find(item => item.slug === home.slug);
      const name = agencyGroupName(group, a => a.name);
      const seen = new Set<string>();
      const routes: MapContextRoute[] = [];
      for (const member of group.members) for (const route of routesByAgency.get(member.slug)?.values() ?? []) {
        if (group.parent) {
          const same = `${route.shortName}\u0000${route.routeType ?? ''}\u0000${route.longName ?? ''}`;
          if (seen.has(same)) continue;
          seen.add(same);
          routes.push({ ...route, agencyName: name, groupSlug: home.slug });
        } else routes.push(route);
      }
      return {
      slug: home.slug,
      name,
      ...(group.parent ? { members: group.members.map(m => m.slug) } : {}),
      display: agency ? agencyNames({ name, cities: agency.cities, displayArea: agency.displayArea, ...(group.parent ? {} : { nameQualifier: agency.nameQualifier }) }).list : { primary: home.slug },
      routeCount: routes.length,
      routes: routes.sort((a, b) => compareRouteNumber(a.shortName, b.shortName, a.longName, b.longName)),
      };
    })
    .sort((a, b) => b.routeCount - a.routeCount || compareAgencyName(a.name, b.name) || a.slug.localeCompare(b.slug));
}

function addMapContextFeature(
  agencies: Agency[],
  routesByAgency: Map<string, Map<string, MapContextRoute>>,
  slug: string,
  feature: MapContextFeature,
): void {
  const properties = feature.properties as {
    routeId?: string;
    routeBranch?: string | null;
    routeShortName?: string;
    routeLongName?: string | null;
    routeType?: number;
  } | null;
  if (!properties?.routeId) return;
  const agencyName = agencies.find(agency => agency.slug === slug)?.name ?? slug;
  const routes = routesByAgency.get(slug) ?? new Map<string, MapContextRoute>();
  const key = buildRouteKey(slug, properties.routeId, properties.routeBranch);
  if (!routes.has(key)) {
    routes.set(key, {
      key,
      agencySlug: slug,
      agencyName,
      shortName: properties.routeShortName ?? properties.routeId,
      longName: properties.routeLongName ?? null,
      label: routeLabels({
        shortName: labelShortNameOf({ routeId: properties.routeId, routeShortName: properties.routeShortName ?? '', routeLongName: properties.routeLongName ?? null }),
        longName: properties.routeLongName ?? null,
        routeType: properties.routeType,
        agencySlug: slug,
        agencyName,
      }),
      routeType: properties.routeType,
    });
  }
  routesByAgency.set(slug, routes);
}

function featureIntersectsBounds(feature: GeoJSON.Feature, bounds: ViewportBounds): boolean {
  if (feature.geometry.type === 'Point') {
    const [lon, lat] = feature.geometry.coordinates;
    return lat >= bounds.s && lat <= bounds.n && lon >= bounds.w && lon <= bounds.e;
  }

  const coordinates = feature.geometry.type === 'LineString'
    ? feature.geometry.coordinates
    : feature.geometry.type === 'MultiLineString'
      ? feature.geometry.coordinates.flat()
      : [];
  if (coordinates.length === 0) return false;

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of coordinates) {
    minLon = Math.min(minLon, lon);
    minLat = Math.min(minLat, lat);
    maxLon = Math.max(maxLon, lon);
    maxLat = Math.max(maxLat, lat);
  }

  return lonLatBboxInViewport([minLon, minLat, maxLon, maxLat], bounds);
}

/** Count unique route shapes that intersect the current map viewport. */
export function getMapContextAgencies(
  agencies: Agency[],
  layers: Record<string, GeoJSON.FeatureCollection>,
  bounds: ViewportBounds | null,
  day: DayType,
): MapContextAgency[] {
  if (!bounds) return [];

  const routesByAgency = new Map<string, Map<string, MapContextRoute>>();
  for (const [slug, collection] of Object.entries(layers)) {
    if (slug.endsWith('-corridors')) continue;
    for (const feature of collection.features) {
      const properties = feature.properties as {
        routeId?: string;
        routeBranch?: string | null;
        routeShortName?: string;
        routeLongName?: string | null;
        day?: DayType;
      } | null;
      if (!properties?.routeId || (properties.day !== undefined && properties.day !== day)) continue;
      if (feature.geometry.type !== 'LineString' && feature.geometry.type !== 'MultiLineString') continue;
      if (!featureIntersectsBounds(feature, bounds)) continue;
      addMapContextFeature(agencies, routesByAgency, slug, feature as MapContextFeature);
    }
  }

  return buildMapContextAgencies(agencies, routesByAgency);
}

/** Build the same context list from MapLibre's already-filtered rendered route features. */
export function getMapContextAgenciesFromFeatures(
  agencies: Agency[],
  features: GeoJSON.Feature[],
): MapContextAgency[] {
  const routesByAgency = new Map<string, Map<string, MapContextRoute>>();
  // A route's full line names its row; segment pieces drawn over it (#1090) come after, and a piece without a branch
  // (section colours) joins the route already listed instead of counting it twice.
  const named = (f: GeoJSON.Feature) => (f.properties as { routeShortName?: unknown } | null)?.routeShortName !== undefined;
  const ordered = [...features.filter(named), ...features.filter(f => !named(f))];
  for (const feature of ordered) {
    const properties = feature.properties as { agencySlug?: string; routeId?: string; routeBranch?: unknown } | null;
    if (!properties?.agencySlug || !properties.routeId) continue;
    if (feature.geometry.type !== 'LineString' && feature.geometry.type !== 'MultiLineString') continue;
    if (properties.routeBranch === undefined && [...(routesByAgency.get(properties.agencySlug)?.keys() ?? [])]
      .some(key => splitRouteKey(key).routeId === properties.routeId)) continue;
    addMapContextFeature(agencies, routesByAgency, properties.agencySlug, feature as MapContextFeature);
  }
  return buildMapContextAgencies(agencies, routesByAgency);
}

/**
 * CIV-3120 (Ryan, 2026-11-27: "Credit an agency in the pill only while at least one of its routes is drawn on the map"):
 * every feed with at least one route in this list, from the same drawn routes the route count reads, sorted.
 */
export function drawnAgencySlugs(list: readonly MapContextAgency[]): string[] {
  return [...new Set(list.filter(a => a.routeCount > 0).flatMap(a => a.members ?? [a.slug]))].sort();
}

/**
 * Collapse feed route IDs that show the same label to a rider, so the In view
 * count and list match the distinct lines on the map (e.g. one overnight line
 * published under several route IDs).
 */
export function dedupeMapContextByDisplay(agencies: MapContextAgency[]): MapContextAgency[] {
  return agencies.map(agency => {
    const keep = new Set(dedupeRouteKeysByDisplay(agency.routes));
    if (keep.size === agency.routes.length) return agency;
    const routes = agency.routes.filter(route => keep.has(route.key));
    return { ...agency, routeCount: routes.length, routes };
  });
}

/**
 * CIV-1967: whether the map's count pills can show. Without In view they wait for the agency data. With it they show the
 * drawn-route count only once it has been measured (null before), and while agencies are still arriving only when it is
 * above zero, so a dense area loading slowly never reads "0 routes · 0 agencies".
 */
export function mapCountsReady(o: { showMapContext: boolean; isLoading: boolean; inViewRouteCount: number | null }): boolean {
  if (!o.showMapContext) return !o.isLoading;
  return o.inViewRouteCount != null && (!o.isLoading || o.inViewRouteCount > 0);
}
