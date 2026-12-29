import type { Agency } from '../../../App';
import { searchFold } from '../../../../shared/searchFold';
import type { ShapeProperties } from '../../../../shared/cardTypes';
import { matchesRouteQuery } from '../../../utils/searchResults';

/** Letters typed before an agency's name can match (CIV-3743: a search length). */
const MIN_NAME_QUERY_CHARS = 3;

/**
 * The agency a search names, so that searching an agency actually restricts the visible routes on the map (in addition
 * to sidebar stats): by slug prefix, or by name from MIN_NAME_QUERY_CHARS letters.
 */
export function matchSearchAgency(ql: string, agencies: Agency[]): string | null {
  const folded = searchFold(ql);
  if (folded && agencies && agencies.length) {
    for (const a of agencies) {
      if (searchFold(a.slug || '').startsWith(folded) || (folded.length >= MIN_NAME_QUERY_CHARS && [a.name || '', ...(a.fullNames ?? [])].some(name => searchFold(name).includes(folded)))) return a.slug;
    }
  }
  return null;
}

/**
 * CIV-7896: whether a typed text keeps a route's line, for lines drawn from the loaded agencies: the same answer as the tiles' filter
 * (routeTextTileFilter). They ignored the text, so a search that left an agency no line in the tiles brought back its whole network.
 */
export function searchedLines(typed: string, agencies: Agency[]): (slug: string, p: ShapeProperties) => boolean {
  if (!typed.trim()) return () => true;
  const named = matchSearchAgency(typed.trim().toLowerCase(), agencies);
  if (named) return slug => slug === named;
  const answers = new Map<string, boolean>();
  return (slug, p) => {
    const key = `${slug}::${p.routeId}::${p.routeShortName}::${p.routeLongName}`;
    let kept = answers.get(key);
    if (kept === undefined) answers.set(key, kept = matchesRouteQuery({ ...p, agencySlug: slug } as ShapeProperties, typed));
    return kept;
  };
}
