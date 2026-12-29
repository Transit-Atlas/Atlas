/**
 * CIV-7517: a route's number as its file gives it: the short name, or where that is blank the number in a long name like "Route 100X Expresslink"
 * (Citylink Edmond), so a route can be left off the map, and matched to another agency's copy, by the same number in both files.
 */
export const publishedRouteNumber = (route: { route_short_name?: string | null; route_long_name?: string | null }): string =>
  route.route_short_name?.trim() || /^route\s+(\d\S*)/i.exec(route.route_long_name?.trim() ?? '')?.[1] || '';

/** The number of one line of the release gate's summary, which keys a route with a blank short name by its route id (Citylink Edmond's "Route 1" is 6049). */
export const lineNumber = (summary: { lineRouteIds?: Record<string, string[]>; lineLongNames?: Record<string, string> }, line: string): string =>
  (summary.lineRouteIds?.[line]?.includes(line) && publishedRouteNumber({ route_long_name: summary.lineLongNames?.[line] })) || line;
