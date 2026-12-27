/**
 * CIV-7449 (Strategy, 2026-12-27): the lines, by name, whose words stay the route card's because the build leaves out trips that leave the stop. Niagara's
 * cleanup (sanitizeNrtFeed) takes every trip of three stops or fewer off the 209 and 216, and those are the only ones that leave these three stops at
 * some hours: the 209 leaves Montrose Rd & Thorold Stone Rd at 7:07 and 8:07 PM on Saturdays, and its line would go.
 * REMOVE this file, its call in noNumberLines.ts and its row in scripts/audit/codeExceptions.ts when CIV-7277 step 3.1 counts these stops' own trips.
 */
export const CUT_TRIP_STOPS: ReadonlySet<string> = new Set([
  'niagara::209|3071', // until CIV-7277 step 3.1
  'niagara::209|3427', // until CIV-7277 step 3.1
  'niagara::216|3305', // until CIV-7277 step 3.1
]);

/** Whether the build leaves out trips of one of the routes that leave one of the stops. */
export const tripsCutAtStop = (slug: string, routeIds: readonly string[], stopIds: readonly string[]): boolean =>
  routeIds.some(routeId => stopIds.some(stopId => CUT_TRIP_STOPS.has(`${slug}::${routeId}|${stopId}`)));
