import { useMemo } from 'react';
import { ROUTE_TEXT_MATCH_MAX, routeTextMatchRank } from '../../../../shared/routeMatch';
import { searchFold } from '../../../../shared/searchFold';

interface Named { key: string; shortName: string; longName: string }

/** Each loaded agency's routes whose name or number folds to something other than its lower case ("Sacré-Coeur"), read once per agency file. */
const foldedNames = new WeakMap<GeoJSON.FeatureCollection, Named[]>();

function namesThatFold(layer: GeoJSON.FeatureCollection): Named[] {
  const known = foldedNames.get(layer);
  if (known) return known;
  const routes = new Map<string, Named>();
  for (const { properties: p } of layer.features) {
    if (!p?.routeId || p.stopId != null) continue;
    const shortName = String(p.routeShortName ?? ''), longName = String(p.routeLongName ?? ''), key = `${p.agencySlug}::${p.routeId}`;
    if (!routes.has(key) && [shortName, longName].some(name => searchFold(name) !== name.toLowerCase())) routes.set(key, { key, shortName, longName });
  }
  const found = [...routes.values()];
  foldedNames.set(layer, found);
  return found;
}

/** The loaded routes a typed text finds by a name the tiles spell another way, as `agency::routeId`. */
export function namesTilesMiss(layers: Record<string, GeoJSON.FeatureCollection> | undefined, typed: string): string[] {
  if (!layers || !searchFold(typed)) return [];
  return Object.values(layers).flatMap(namesThatFold).filter(r => routeTextMatchRank(r, typed) <= ROUTE_TEXT_MATCH_MAX).map(r => r.key).sort();
}

/**
 * CIV-7896: a tile filter can't take accents off a name, so "Sacre-Coeur" was listed while its line left the map. These routes come from the loaded
 * agencies instead. The list keeps its identity until a route joins or leaves it, so an agency finishing loading doesn't restyle the map (CIV-4184).
 */
export function useNamesTilesMiss(layers: Record<string, GeoJSON.FeatureCollection> | undefined, typed: string): readonly string[] {
  const found = useMemo(() => namesTilesMiss(layers, typed).join('\n'), [layers, typed]);
  return useMemo(() => (found ? found.split('\n') : []), [found]);
}
