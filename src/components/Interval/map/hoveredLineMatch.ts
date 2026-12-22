import type { HoveredBranch } from '../../../../shared/cardTypes';

/**
 * The map-line test for a hovered card row, beside the route test: its direction, its destination and, when the hover names
 * one, its pattern (#1064; '' is the row with no pattern, CIV-5558). CIV-5564: a row with no map line of its own (a branch
 * piece the card names from its pieces) lights the line its trips ride (mapLine) instead of matching nothing.
 */
export function hoveredLineMatch(hoveredBranch: HoveredBranch): unknown[] {
  const line = hoveredBranch.mapLine;
  // CIV-6569 (#1893): a stop card's route row hovers with only its routeKey; a test on a field the hover doesn't carry put
  // `undefined` in the expression and the map rejected the line styling, as applyStopFocusPaint already leaves them out.
  const headsignMatch = line
    ? [['==', ['get', 'headsign'], line.headsign]]
    : hoveredBranch.headsigns?.length
      ? [['in', ['get', 'headsign'], ['literal', hoveredBranch.headsigns]]]
      : hoveredBranch.headsign != null ? [['==', ['get', 'headsign'], hoveredBranch.headsign]] : [];
  const variant = line ? line.routeVariant : hoveredBranch.routeVariant;
  return [
    ...(hoveredBranch.directionId != null ? [['==', ['get', 'directionId'], hoveredBranch.directionId]] : []),
    ...headsignMatch,
    ...(variant != null ? [['==', ['coalesce', ['get', 'routeVariant'], ''], variant]] : []),
  ];
}
