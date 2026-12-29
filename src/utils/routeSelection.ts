import { publishedRouteNumber } from '../../shared/publishedRouteNumber';
import { splitRouteKey } from '../../shared/routeKey';

/** A link's route with no card to show: whether another day has it, and when it's back if it's out for a break. */
export interface MissingRoute { key: string; found: boolean; backOn?: string | null }

interface RouteSelectionProperties {
  routeId?: string;
  routeShortName?: string | null;
  routeLongName?: string | null;
  day?: string;
}

/**
 * Keep a selected logical route when an agency uses different route IDs on
 * different service days (for example Visalia's 6A and 6AW).
 *
 * Route IDs remain the normal identity. We only switch IDs when the selected
 * ID is absent for the active day and exactly one same-name route exists there.
 */
export function resolveRouteSelectionForDay(
  selectedRoute: string,
  agencySlug: string,
  features: GeoJSON.Feature[],
  day: string,
): string | null {
  const separator = selectedRoute.indexOf('::');
  if (separator < 0) return null;
  const selectedRouteId = selectedRoute.slice(separator + 2);
  if (!selectedRouteId) return null;

  const routeFeatures = features
    .map(f => f.properties as RouteSelectionProperties | null)
    .filter((p): p is RouteSelectionProperties => !!p?.routeId);
  const selectedFeature = routeFeatures.find(p => p.routeId === selectedRouteId);
  if (!selectedFeature) return null;

  const isActiveDay = (p: RouteSelectionProperties) => p.day === undefined || p.day === day;
  if (routeFeatures.some(p => p.routeId === selectedRouteId && isActiveDay(p))) {
    return `${agencySlug}::${selectedRouteId}`;
  }

  const sameLogicalRouteIds = new Set(
    routeFeatures
      .filter(p =>
        isActiveDay(p) &&
        p.routeShortName === selectedFeature.routeShortName &&
        (p.routeLongName ?? null) === (selectedFeature.routeLongName ?? null),
      )
      .map(p => p.routeId as string),
  );

  return sameLogicalRouteIds.size === 1
    ? `${agencySlug}::${[...sameLogicalRouteIds][0]}`
    : null;
}

/** Whether the agency's data has the route on any day (N17 tells "no service today" apart from N18 "not found"). */
export function routeOnAnyDay(selectedRoute: string, features: GeoJSON.Feature[]): boolean {
  const separator = selectedRoute.indexOf('::');
  const routeId = separator < 0 ? '' : selectedRoute.slice(separator + 2);
  return !!routeId && features.some(f => (f.properties as RouteSelectionProperties | null)?.routeId === routeId);
}

/** The day a link's route runs again (YYYY-MM-DD), where the agency's file lists it as out for a break; null from that day on (CIV-6314). */
export function routeBackOn(selectedRoute: string, stoppedRoutes: ReadonlyArray<{ routeId: string; backOn: string }> | undefined, today: string): string | null {
  const { routeId } = splitRouteKey(selectedRoute);
  const backOn = stoppedRoutes?.find(r => r.routeId === routeId)?.backOn;
  return backOn && backOn > today ? backOn : null;
}

type SharingAgency = { slug: string; shownUnder?: Record<string, string> };

/** Where a link's route may be now, once its agency no longer shows it: the same route ID under each agency it shares routes with (CIV-7897). */
export function movedRouteKeys(selectedRoute: string, agencies: readonly SharingAgency[]): string[] {
  const { agencySlug } = splitRouteKey(selectedRoute);
  const partners = new Set(Object.values(agencies.find(a => a.slug === agencySlug)?.shownUnder ?? {}));
  return agencies.filter(a => partners.has(a.slug)).map(a => a.slug + selectedRoute.slice(agencySlug.length));
}

/** Whether the route found under the other agency is the shared one: its number is listed as shown there, so another route with the same ID never opens. */
export function isMovedRoute(from: string, to: string, agencies: readonly SharingAgency[], features: GeoJSON.Feature[]): boolean {
  const target = splitRouteKey(to);
  const shownUnder = agencies.find(a => a.slug === splitRouteKey(from).agencySlug)?.shownUnder ?? {};
  return features.some(f => {
    const p = f.properties as RouteSelectionProperties | null;
    return p?.routeId === target.routeId && shownUnder[publishedRouteNumber({ route_short_name: p.routeShortName, route_long_name: p.routeLongName })] === target.agencySlug;
  });
}

/** Whether the stop found under the other agency is one the shared routes use: the same stop ID, served there by a route that moved (CIV-7897). */
export function isMovedStop(from: string, to: string, agencies: readonly SharingAgency[], features: GeoJSON.Feature[]): boolean {
  const [slug, stopId] = to.split('::');
  const stop = features.find(f => (f.properties as { stopId?: string } | null)?.stopId === stopId)?.properties as { routeIds?: string[] } | undefined;
  return !!stop?.routeIds?.some(id => isMovedRoute(from, `${slug}::${id}`, agencies, features));
}
