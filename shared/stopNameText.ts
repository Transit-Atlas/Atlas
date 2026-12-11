/**
 * Stop and place names, normalised for matching a typed place against stop names (CIV-1864): the MCP's routes_near and
 * trip_time read the same rules. "Stn" is "station", "St" is "street", punctuation is a space.
 */
export function stopMatchText(s: string): string {
  // #1773: accents fold to their letters ("Aéroport Montréal" reads as "aeroport montreal"), as hyphens fold to spaces.
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\bstn\b/g, 'station').replace(/\bst\b\.?/g, 'street').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** A place's parts, for a corner ("Bathurst and Bloor", "King & Spadina", "Main at Queen"): each street on its own. */
export function placeParts(place: string): string[] {
  return place.toLowerCase().replace(/\bstn\b/g, 'station').replace(/\bst\b\.?/g, 'street').split(/\s*(?:\band\b|&|\bat\b|\/|,|\+)\s*/).map(stopMatchText).filter(Boolean);
}

/**
 * CIV-4720: whether a typed stop name names a different stop from the one a stop_id matched ("Oakwood & Eglinton" against
 * Oakwood Ave at St Clair Ave West): some street of the typed corner is missing from the matched name.
 */
export function stopNameNamesOther(asked: string, matched: string): boolean {
  const matchedText = stopMatchText(matched);
  return asked.trim() !== '' && !placeParts(asked).every(p => matchedText.includes(p.split(' ')[0]));
}

/**
 * CIV-4982 (#1537): words that say a stop is a station of some kind, not which one. Agencies name the same place with
 * different ones (MiWay's "Kipling Terminal" is the TTC's Kipling Station), so a typed place may swap one for another.
 */
export const STATION_KIND_WORDS: ReadonlySet<string> = new Set(['station', 'terminal', 'terminus', 'loop', 'hub', 'exchange', 'interchange']);
