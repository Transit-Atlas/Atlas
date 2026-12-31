/** What a long name may put before the route's number: "Route 2", "Rt 4X Conway", "#1 MCC", or nothing ("10 Vidal"). */
export const ROUTE_NUMBER_PREFIXES = ['route ', 'rt ', '#', ''] as const;

/**
 * CIV-7517, CIV-7896: a route's number as its file gives it: the short name, or where that is blank the number its long name starts with, as in
 * "Route 100X Expresslink" (Citylink Edmond). Search and the map's line filter (routeMatchTiles.ts, from the same list) find routes by it, and an
 * old link to a route that moved to another agency (CIV-7897) finds it there by it.
 */
export function publishedRouteNumber(route: { route_short_name?: string | null; route_long_name?: string | null }): string {
  const short = route.route_short_name?.trim();
  if (short) return short;
  const name = (route.route_long_name ?? '').trim();
  const prefix = ROUTE_NUMBER_PREFIXES.find(p => name.toLowerCase().startsWith(p) && /\d/.test(name.charAt(p.length)));
  return prefix == null ? '' : name.slice(prefix.length).split(/\s/)[0];
}
