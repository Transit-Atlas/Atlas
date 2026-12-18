/**
 * Suggested-route grouping for agencies that publish one route per direction.
 * BART's public route names use a -N/-S suffix for this purpose.
 */
export function suggestedRouteGroupKey(agencySlug: string, shortName: string): string {
  if (agencySlug === 'bart') {
    return shortName.replace(/-[NS]$/i, '');
  }
  return shortName;
}

/** The short name a suggested route's label is built from: the grouped name for BART, the feed's label name otherwise. */
export function suggestedRouteLabelShortName(agencySlug: string, shortName: string, labelShortName: string): string {
  return agencySlug === 'bart' ? suggestedRouteGroupKey(agencySlug, shortName) : labelShortName;
}

export function combineSuggestedRouteNames(names: string[]): string | null {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return null;
  if (unique.length === 1) return unique[0];

  const directions = unique
    .map(name => name.match(/^(.+?)\s+to\s+(.+)$/i))
    .filter((match): match is RegExpMatchArray => match != null);
  if (directions.length === unique.length) {
    const endpoints = [...new Set(directions.flatMap(match => [match[1], match[2]]))];
    if (endpoints.length === 2) return `${endpoints[0]} ↔ ${endpoints[1]}`;
  }

  return unique.join(' / ');
}
