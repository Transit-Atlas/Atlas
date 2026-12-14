// The one test and settled rule for an uneven shared stretch's range (CIV-5368), shared by the route card's Shared stretch line
// (routeCardTrunk, routeCardRowHelpers) and combined_frequency (mcp/tripData). No imports, so neither side forms a cycle.
/** CIV-5368 (Ryan, 2026-12-13, "1"): the settled rule that shows an uneven shared stretch's range below the one range rule's 5-minute floor. */
export const UNEVEN_SHARED_RANGE_RULE = "CIV-5368: uneven service on a shared stretch reads as a range, the combined_frequency reading to its figure";
