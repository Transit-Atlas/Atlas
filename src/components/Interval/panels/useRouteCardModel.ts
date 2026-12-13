import React from 'react';
import type { ShapeProperties, TimePeriod } from '../../../hooks/useIntervalStats';
import { FEATURES } from '../../../../shared/config';
import { buildRouteCardModel } from '../../../../shared/routeCardRows';
import { dirIdNum } from '../../../../shared/routeCardTrunk';
import { buildDirectionGroups } from '../../../../shared/routeCardDirectionGroups';
import { keepRowsThatWouldGo } from '../../../../shared/routeCardKeptRows';
import type { CurrentRouteData, DirectionGroup } from './RouteCardHeadway';

/** The card's rows, built once (CIV-987): every part of the card reads this model. */
export function useRouteCardModel(args: {
  currentRoute: CurrentRouteData;
  directionGroups: DirectionGroup[];
  agencyFeatures: readonly GeoJSON.Feature[] | undefined;
  period: TimePeriod;
  maxHeadway: number;
  nightView: boolean;
  stableColors: boolean;
  hideSpan: boolean;
}) {
  const { currentRoute, directionGroups, agencyFeatures, period, maxHeadway, nightView, stableColors, hideSpan } = args;
  return React.useMemo(() => {
    const input = {
      directions: currentRoute.directions,
      routeShortName: currentRoute.routeShortName,
      routeLongName: currentRoute.routeLongName,
      directionGroups,
      agencyFeatures,
      period,
      maxHeadway,
      nightView,
      stableColors,
      hideSpan,
      sectionColours: FEATURES.segmentColours,
    };
    const atMapStop = buildRouteCardModel(input);
    // CIV-3676: a row today's card shows (read at its last stop) stays when the map-stop reading would drop it.
    const lastStop = (currentRoute as { lastStopDirections?: ShapeProperties[] }).lastStopDirections;
    if (!lastStop || nightView) return atMapStop;
    // Today's groups take the card's own direction names (its overrides live with the card's groups).
    const todayGroups = buildDirectionGroups({ ...currentRoute, directions: lastStop }, period).map(g => {
      const named = directionGroups.find(d => dirIdNum(d.dirId) === dirIdNum(g.dirId));
      return named?.boundLabel ? { ...g, boundLabel: named.boundLabel } : g;
    });
    const today = buildRouteCardModel({ ...input, directions: lastStop, directionGroups: todayGroups });
    return keepRowsThatWouldGo(atMapStop, today, period);
  }, [currentRoute, directionGroups, agencyFeatures, period, maxHeadway, nightView, stableColors, hideSpan]);
}
