import { useMemo } from 'react';
import type { Agency } from '../../../App';
import { searchFold } from '../../../../shared/searchFold';
import type { ShapeProperties } from '../../../../shared/cardTypes';
import { matchesRouteQuery } from '../../../utils/searchResults';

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

type Layers = Record<string, GeoJSON.FeatureCollection>;

/**
 * CIV-7896: whether a typed text finds a route, or names an agency, of those on the map, in any part of the day. Where it finds none ("King St" in
 * Toronto, which only stops match) there is nothing to narrow to, so the lines stay.
 */
export function findsLines(typed: string, agencies: Agency[], layers: Layers, shown: readonly string[]): boolean {
  const named = new Set(searchedAgencies(typed, agencies)), checked = new Set<string>();
  return shown.some(slug => named.has(slug) || !!layers[slug]?.features.some(({ properties: p }) => {
    const key = `${slug}::${p?.routeId}`;
    if (!p?.routeId || p.stopId != null || checked.has(key)) return false;
    checked.add(key);
    return matchesRouteQuery({ ...p, agencySlug: slug } as ShapeProperties, typed);
  }));
}

/**
 * CIV-7896: whether a typed text keeps a route's line, for lines drawn from the loaded agencies: the same answer as the tiles' filter
 * (routeTextTileFilter). They ignored the text, so a search that left an agency no line in the tiles brought back its whole network.
 */
export function searchedLines(typed: string, agencies: Agency[], layers?: Layers, shown?: readonly string[]): (slug: string, p: ShapeProperties) => boolean {
  if (!typed.trim() || (layers && shown && !findsLines(typed, agencies, layers, shown))) return () => true;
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
 * CIV-7896: the frequency pieces drawn over the lines, for the routes a typed text keeps. They carry no name to filter by, so with a frequency filter
 * on, a search left every other route's pieces drawn. `layers` gives each piece's route its number and name.
 */
export function searchedPieces<F extends GeoJSON.Feature>(pieces: F[], typed: string, agencies: Agency[], layers: Layers | undefined, shown: readonly string[]): F[] {
  if (!typed.trim() || !pieces.length || !findsLines(typed, agencies, layers ?? {}, shown)) return pieces;
  const searched = searchedLines(typed, agencies), kept = new Set<string>();
  for (const slug of new Set(pieces.map(f => f.properties?.agencySlug as string))) {
    for (const { properties: p } of layers?.[slug]?.features ?? []) if (p?.routeId && searched(slug, p as ShapeProperties)) kept.add(`${slug}::${p.routeId}`);
  }
  return pieces.filter(f => kept.has(`${f.properties?.agencySlug}::${f.properties?.routeId}`));
}

export function useSearchedPieces<F extends GeoJSON.Feature>(pieces: F[], typed: string, agencies: Agency[], layers: Layers | undefined, shown: Layers | undefined): F[] {
  return useMemo(() => searchedPieces(pieces, typed, agencies, layers, Object.keys(shown ?? {})), [pieces, typed, agencies, layers, shown]);
}
