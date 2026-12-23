import { buildZoomHeadwayGateExpression } from '../../../../shared/colors';
import { concatFilters } from './routeStyle';
import { studioAgencyFocus, type SelectedRouteFadeState } from './selectedRouteFadeMatch';

/**
 * An agency stands out and no route is picked: History's open agency, or Studio's remembered one. Its lines and the dimmed
 * rest are drawn at a flat strength, whatever today's frequency. The paint (useRouteStyling) and the click target below
 * both read this, so a line can't be drawn by one rule and clicked by another.
 */
export function agencyFocusShown(state: SelectedRouteFadeState): boolean {
  return state.historyOverlay ? !!state.historyOverlay.slug && !state.historyOverlay.routeShortName : studioAgencyFocus(state);
}

/**
 * Whether the route lines are hidden by zoom and today's frequency (the zoom gate). Never while an agency stands out, nor in
 * History's year view: CIV-6796 (Atlas-Internal#2035), picking a route there brought the gate back, so today's frequency hid
 * 124 of the year's other TTC lines instead of fading them.
 */
export function zoomGateApplies(state: SelectedRouteFadeState): boolean {
  return !state.historyOverlay?.slug && !agencyFocusShown(state);
}

/**
 * The click target of the route lines: what they draw. Where the zoom gate applies, a route with no service in the period
 * has no invisible target (GO 37 at midday). CIV-6693 (Atlas-Internal#2004): the gate stayed on in History's year view,
 * whose lines are drawn without it, so 174 of the TTC's 209 lines overnight took no click.
 */
export function routeHitFilter(routeFilter: unknown, gateHeadwayExpr: unknown, state: SelectedRouteFadeState): unknown {
  return zoomGateApplies(state) ? concatFilters(routeFilter, buildZoomHeadwayGateExpression(gateHeadwayExpr)) : routeFilter;
}
