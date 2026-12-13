// The one test and settled rule for an uneven shared stretch's range (CIV-5368), shared by the route card's Shared stretch line
// (routeCardTrunk, routeCardRowHelpers) and combined_frequency (mcp/tripData). No imports, so neither side forms a cycle.
/** CIV-5368 (Ryan, 2026-12-13, "1"): the settled rule that shows an uneven shared stretch's range below the one range rule's 5-minute floor. */
export const UNEVEN_SHARED_RANGE_RULE = 'CIV-5368: uneven service on a shared stretch reads as a range, its average wait to its typical one';

/**
 * CIV-5368 (Ryan, 2026-12-13, picked 1: "Both say \"every 3–5 min\""): the shorter end of an uneven stretch's range, the window over
 * its departures (TTC 504 King, weekday Midday: 107 trips in 6 hours at King & Church, about 2.5, 2.5 then 5 min apart, read
 * "every 5" on the card and "every 3" in combined_frequency). Null where that rounds to the figure or slower (steady service).
 * The one test the route card's Shared stretch line and combined_frequency both use.
 */
export function unevenLowEnd(departures: number, windowMinutes: number, value: number): number | null {
  if (!(departures > 0) || !(windowMinutes > 0)) return null;
  const low = Math.round(windowMinutes / departures);
  return low >= 1 && low < Math.round(value) ? low : null;
}
