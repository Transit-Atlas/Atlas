import { publishedRouteNumber } from '../shared/publishedRouteNumber.js';

/** CIV-7517: the number of one line of the release gate's summary, which keys a route with a blank short name by its route id (Citylink Edmond's "Route 1" is 6049). */
export const lineNumber = (summary: { lineRouteIds?: Record<string, string[]>; lineLongNames?: Record<string, string> }, line: string): string =>
  (summary.lineRouteIds?.[line]?.includes(line) && publishedRouteNumber({ route_long_name: summary.lineLongNames?.[line] })) || line;
