import { buildZoomHeadwayGateExpression } from '../../../../shared/colors';
import { concatFilters } from './routeStyle';
import { selectedRouteFadeMatch, studioAgencyFocus, type SelectedRouteFadeState } from './selectedRouteFadeMatch';

/**
 * An agency stands out and no route is picked: History's open agency, or Studio's remembered one. Its lines and the dimmed
 * rest are drawn at a flat strength, whatever today's frequency. The paint (useRouteStyling) and the click target below
 * both read this, so a line can't be drawn by one rule and clicked by another.
 */
export function agencyFocusShown(state: SelectedRouteFadeState): boolean {
  return state.historyOverlay ? !!state.historyOverlay.slug && !state.historyOverlay.routeShortName : studioAgencyFocus(state);
}

/**
 * The click target of the route lines: what they draw. The lines fade out by zoom and today's frequency (the zoom gate), so
 * a route with no service in the period has no invisible target (GO 37 at midday). CIV-6693 (Atlas-Internal#2004): that
 * gate stayed on in History's year view, whose lines are drawn without it, so 174 of the TTC's 209 lines overnight took no
 * click. With History's route picked, that route is drawn whole and the rest follow the gate.
 */
export function routeHitFilter(routeFilter: unknown, gateHeadwayExpr: unknown, state: SelectedRouteFadeState): unknown {
  if (agencyFocusShown(state)) return routeFilter;
  const gate = buildZoomHeadwayGateExpression(gateHeadwayExpr);
  return concatFilters(routeFilter, state.historyOverlay?.routeShortName ? ['any', selectedRouteFadeMatch(state), gate] : gate);
}
