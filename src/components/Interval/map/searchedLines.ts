import { useMemo } from 'react';
import type { Agency } from '../../../App';
import { searchFold } from '../../../../shared/searchFold';
import type { ShapeProperties } from '../../../../shared/cardTypes';
import type { ViewportBounds } from '../../../hooks/useIntervalStats';
import { featureInViewport, matchesRouteQuery } from '../../../utils/searchResults';

/** Letters typed before an agency's name can match (CIV-3743: a search length). */
const MIN_NAME_QUERY_CHARS = 3;

/**
 * The agencies a search names, whose whole networks stay on the map: by slug prefix, or by name from MIN_NAME_QUERY_CHARS letters.
 * They join the routes the text finds and never replace them (CIV-7896): "King" names Kingston's agency, and with only the TTC on the map
 * keeping that agency alone left nothing drawn.
 */
export function searchedAgencies(typed: string, agencies: Agency[]): string[] {
  const folded = searchFold(typed);
  if (!folded) return [];
  return (agencies ?? []).filter(a => searchFold(a.slug || '').startsWith(folded)
    || (folded.length >= MIN_NAME_QUERY_CHARS && [a.name || '', ...(a.fullNames ?? [])].some(name => searchFold(name).includes(folded)))).map(a => a.slug);
}

/**
 * CIV-7896: whether a typed text keeps a route's line, for lines drawn from the loaded agencies: the same answer as the tiles' filter
 * (routeTextTileFilter). They ignored the text, so a search that left an agency no line in the tiles brought back its whole network.
 */
export function searchedLines(typed: string, agencies: Agency[]): (slug: string, p: ShapeProperties) => boolean {
  if (!typed.trim()) return () => true;
  const named = new Set(searchedAgencies(typed, agencies));
  const answers = new Map<string, boolean>();
  return (slug, p) => {
    if (named.has(slug)) return true;
    const key = `${slug}::${p.routeId}::${p.routeShortName}::${p.routeLongName}`;
    let kept = answers.get(key);
    if (kept === undefined) answers.set(key, kept = matchesRouteQuery({ ...p, agencySlug: slug } as ShapeProperties, typed));
    return kept;
  };
}

/**
 * CIV-7896: the typed text the map narrows to, or none where it finds nothing in view: no route in any part of the day, and no agency. Only stops match
 * "King St" in Toronto, so there is nothing to narrow to and the lines stay. An agency the search loaded from somewhere else doesn't count (WMATA has a
 * "Ballston-King St"), nor one that is switched off. With no agency in view loaded yet, the text narrows the map as it is.
 */
export function mapSearchText(typed: string, agencies: Agency[], layers: Record<string, GeoJSON.FeatureCollection> | undefined, selected: ReadonlySet<string> | undefined, bounds: ViewportBounds | null): string {
  if (!typed.trim() || !layers || !bounds) return typed;
  const kept = searchedLines(typed, agencies), checked = new Set<string>();
  for (const [slug, { features }] of Object.entries(layers)) {
    if (selected && !selected.has(slug)) continue;
    for (const f of features) {
      const p = f.properties;
      if (!p?.routeId || p.stopId != null || !featureInViewport(f, bounds)) continue;
      const key = `${slug}::${p.routeId}`;
      if (checked.has(key)) continue;
      checked.add(key);
      if (kept(slug, p as ShapeProperties)) return typed;
    }
  }
  return checked.size ? '' : typed;
}

/**
 * CIV-7896: the frequency pieces drawn over the lines, for the routes a typed text keeps. They carry no name to filter by, so with a frequency filter
 * on, a search left every other route's pieces drawn. `layers` gives each piece's route its number and name.
 */
export function searchedPieces<F extends GeoJSON.Feature>(pieces: F[], typed: string, agencies: Agency[], layers: Record<string, GeoJSON.FeatureCollection> | undefined): F[] {
  if (!typed.trim() || !pieces.length) return pieces;
  const searched = searchedLines(typed, agencies), kept = new Set<string>();
  for (const slug of new Set(pieces.map(f => f.properties?.agencySlug as string))) {
    for (const { properties: p } of layers?.[slug]?.features ?? []) if (p?.routeId && searched(slug, p as ShapeProperties)) kept.add(`${slug}::${p.routeId}`);
  }
  return pieces.filter(f => kept.has(`${f.properties?.agencySlug}::${f.properties?.routeId}`));
}

export function useSearchedPieces<F extends GeoJSON.Feature>(pieces: F[], typed: string, agencies: Agency[], layers: Record<string, GeoJSON.FeatureCollection> | undefined): F[] {
  return useMemo(() => searchedPieces(pieces, typed, agencies, layers), [pieces, typed, agencies, layers]);
}
