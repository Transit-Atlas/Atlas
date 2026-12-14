/**
 * Per-period values of a route for History, read by the map's own reader (CIV-4881): routeGradeByPeriod over
 * routeFilterReading, the filter's wait (null where the map reads Irregular or no service), on copies normalized the way
 * the app loads an agency. Never its own copy of the rule. Shared by the weekday rep and the weekend days (CIV-1425), in
 * its own file so historyV2 and historyWeekend can both use it without an import cycle.
 */
import type { HeadwayByPeriod } from '../shared/config.js';
import { normalizeRouteFilterFeatures } from '../shared/routeFilterNormalize.js';
import { routeGradeByPeriod } from '../shared/routeGradeByPeriod.js';

export function periodsOf(features: Record<string, unknown>[]): HeadwayByPeriod | undefined {
  // Read on copies, as listLowEnd does, never on the features being written.
  const copies = features.map(f => ({ properties: { ...f } }));
  normalizeRouteFilterFeatures(copies);
  return routeGradeByPeriod(copies.map(c => c.properties)) as HeadwayByPeriod | undefined;
}
