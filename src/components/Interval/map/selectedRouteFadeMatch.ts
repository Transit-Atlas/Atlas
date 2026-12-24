import { historyOverlaySlugs, type HistoryMapOverlay } from '../../../context/HistoryMapOverlay';
import { historyTileKeyExpression } from '../../../../shared/historyYearMap';
import { routeKeyMatchExpression } from '../../../../shared/tileFilterExprs';

export interface SelectedRouteFadeState {
  historyOverlay: Pick<HistoryMapOverlay, 'slug' | 'slugs' | 'routeShortName'> | null;
  /** Studio's remembered agency (#1744). */
  focusAgencySlugs?: readonly string[] | null;
  focusRoutes?: readonly string[] | null;
  selectedRoute: string | null;
  hoveredSearchRoute: string | null;
  /** A selected on-demand zone: it matches no fixed route, so the fade dims every route. */
  onDemandFocus: unknown;
}

/**
 * CIV-3824 (#2117, Ryan: "I dont know if studio doesnt use the same fading either in light mode"): the lines a selected-route
 * fade picks out, or null when no route is picked. One answer for every layer that fades (the route lines and, over them,
 * the section colours), so a page can't pick a route on one layer and not another. In order: History's route, then
 * History's open agency (an agency focus, not a route: null), Studio's focus routes, a picked route, a hovered search
 * result, an on-demand zone. Studio's remembered agency gives way to a picked route: with TTC remembered and 510 open,
 * every TTC line stayed at full strength behind it.
 */
export function selectedRouteFadeMatch(state: SelectedRouteFadeState): unknown | null {
  const { historyOverlay } = state;
  if (historyOverlay?.routeShortName) {
    return ['all',
      ['in', ['get', 'agencySlug'], ['literal', historyOverlaySlugs(historyOverlay)]],
      ['==', historyTileKeyExpression(), historyOverlay.routeShortName],
    ];
  }
  if (historyOverlay?.slug || studioAgencyFocus(state)) return null;
  if (state.focusRoutes?.length) return ['any', ...state.focusRoutes.map(key => routeKeyMatchExpression(key))];
  if (state.selectedRoute) return routeKeyMatchExpression(state.selectedRoute);
  if (state.hoveredSearchRoute) return routeKeyMatchExpression(state.hoveredSearchRoute);
  if (state.onDemandFocus) return ['==', ['get', 'routeId'], ''];
  return null;
}

/** Studio's remembered agency stands out (the rest dimmed) only while no route is picked. */
export function studioAgencyFocus(state: Pick<SelectedRouteFadeState, 'historyOverlay' | 'focusAgencySlugs' | 'selectedRoute'>): boolean {
  return !state.historyOverlay && !!state.focusAgencySlugs?.length && !state.selectedRoute;
}
