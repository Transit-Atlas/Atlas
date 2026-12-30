import { useMemo } from 'react';
import type { Agency } from '../../App';
import type { ShapeProperties } from '../../../shared/cardTypes';
import type { AgencyLayers, ViewportBounds } from '../../hooks/useIntervalStats';
import { mapSearchText, searchedLines } from '../../components/Interval/map/searchedLines';

/**
 * CIV-8041: how many of the routes the filters keep in view the map still draws for a typed text, by the map's own search rule. The count at the
 * bottom right left the text out, so typing "504" in Toronto drew one route beside "105 routes". Null while there are no counts, or where the
 * count is taken from the lines drawn (`off`), which follow the text already.
 */
export function useSearchedRouteCount({ off, routes, typed, agencies, layers, selected, bounds }: {
  off: boolean;
  /** One entry for each route the filters keep in view (useIntervalStats' matchingRoutes). */
  routes: readonly ShapeProperties[] | undefined;
  typed: string;
  agencies: Agency[];
  layers: AgencyLayers;
  selected: ReadonlySet<string>;
  bounds: ViewportBounds | null;
}): number | null {
  return useMemo(() => {
    if (off || !routes) return null;
    const text = mapSearchText(typed, agencies, layers, selected, bounds);
    if (!text) return routes.length;
    const kept = searchedLines(text, agencies);
    return routes.filter(p => kept(p.agencySlug ?? '', p)).length;
  }, [off, routes, typed, agencies, layers, selected, bounds]);
}
