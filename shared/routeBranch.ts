/**
 * Ride On publishes Flash Orange and Flash Blue under one GTFS route record.
 * The branch name is part of each trip headsign, so derive it during every
 * processing run instead of maintaining a separate data override.
 */
export function deriveRouteBranch(
  agencySlug: string | null | undefined,
  routeShortName: string | null | undefined,
  headsign: string | null | undefined,
): string | null {
  if (agencySlug !== 'rideon' || routeShortName?.toUpperCase() !== 'FLASH' || !headsign) return null;
  // CIV-6749: the feed writes the name last for Orange and first for Blue ("(Blue) Columbia Merriweather Dr").
  const match = headsign.match(/^\s*\(\s*(Orange|Blue)\s*\)|\(\s*(Orange|Blue)\s*\)\s*$/i);
  const name = match?.[1] ?? match?.[2];
  return name ? name[0].toUpperCase() + name.slice(1).toLowerCase() : null;
}
