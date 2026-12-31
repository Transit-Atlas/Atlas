/**
 * CIV-7449 (Strategy, 2026-12-27): the lines, by name, whose words stay the route card's because the build leaves out trips that leave the stop. Niagara's
 * cleanup (sanitizeNrtFeed) takes every trip of three stops or fewer off the 209 and 216, and those are the only ones that leave these three stops at
 * some hours: the 209 leaves Montrose Rd & Thorold Stone Rd at 7:07 and 8:07 PM on Saturdays, and its line would go.
 * CIV-7591: the wait of a line that has one stays too, as the build sees only the buses that end there (CIV-7949 ends this).
 * REMOVE this file, its calls in noNumberLines.ts and stopLeavingValues.ts and its rows in scripts/audit/codeExceptions.ts when CIV-7277 step 3.1 counts these stops' own trips.
 */
export const CUT_TRIP_STOPS: ReadonlySet<string> = new Set([
  'niagara::209|3071', // until CIV-7277 step 3.1
  'niagara::209|3427', // until CIV-7277 step 3.1
  'niagara::216|3305', // until CIV-7277 step 3.1
]);

/**
 * CIV-7449 (Strategy, 2026-12-28): two more lines, by name, in one part of one day each, that keep the route card's words though the saved hours have no
 * bus leaving. No rule covers them, and each has a bus people use:
 * - Houston 237 at Baytown Park & Ride: its trip ends at a stop closed to riders, and the same bus leaves there that minute as the 236, still signed
 *   Downtown.
 * - Valley Metro 685 at Thomas Rd & Desert Sky TC: one bus leaves, at 3:06 AM after a Friday only.
 * CIV-7802 (Strategy, 2026-12-31): two more, whose count takes in Friday night's last bus. Chicago's 82 to Congress leaves Homan & Jackson at 2:02 AM on
 * Saturday's list, so the count is 7 for the 6 that are Saturday's own (4:18 to 5:40), and 2 for 1 at Homan & Monroe.
 */
export const KEPT_STOP_LINES: ReadonlySet<string> = new Set([
  'metrohouston::237|11605|Weekday|overnight', // until CIV-7277 step 3.1
  'valleymetro::685|2014|Weekday|overnight', // until CIV-7277 step 3.1
  'cta::82|11177|Saturday|overnight', // until CIV-7277 step 3.1
  'cta::82|15673|Saturday|overnight', // until CIV-7277 step 3.1
]);

/** Whether a line of one of the routes, at one of the stops, keeps the route card's words by name in this part of this day. */
export const keepsWordsByName = (slug: string, routeIds: readonly string[], stopIds: readonly string[], day: string, period: string): boolean =>
  routeIds.some(routeId => stopIds.some(stopId => CUT_TRIP_STOPS.has(`${slug}::${routeId}|${stopId}`) || KEPT_STOP_LINES.has(`${slug}::${routeId}|${stopId}|${day}|${period}`)));
