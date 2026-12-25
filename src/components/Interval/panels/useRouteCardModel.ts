import React from 'react';
import type { Agency } from '../../../App';
import type { TimePeriod } from '../../../hooks/useIntervalStats';
import { FEATURES } from '../../../../shared/config';
import { routeDirectionOverrides } from '../../../../shared/routeCardDirectionGroups';
import { shownRouteCard, withHoveredParts, type CardRoute } from '../../../../shared/routeCardHoverRows';
import type { CurrentRouteData, DirectionGroup } from './RouteCardHeadway';

/** The card's rows, built once (CIV-987): every part of the card reads this model. */
export function useRouteCardModel(args: {
  currentRoute: CurrentRouteData;
  routeAgency: Agency | undefined;
  directionGroups: DirectionGroup[];
  agencyFeatures: readonly GeoJSON.Feature[] | undefined;
  period: TimePeriod;
  maxHeadway: number;
  nightView: boolean;
  stableColors: boolean;
  hideSpan: boolean;
}) {
  const { currentRoute, routeAgency, directionGroups, agencyFeatures, period, maxHeadway, nightView, stableColors, hideSpan } = args;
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
    const { directionHeadsigns } = routeDirectionOverrides(routeAgency ? [routeAgency] : [], routeAgency?.slug, currentRoute.routeShortName);
    const route = { ...(currentRoute as CurrentRouteData & Pick<CardRoute, 'lastStopDirections' | 'inFeedOrder'>), directionHeadsigns };
    return withHoveredParts(route, input, shownRouteCard(route, input));
  }, [currentRoute, routeAgency, directionGroups, agencyFeatures, period, maxHeadway, nightView, stableColors, hideSpan]);
}
