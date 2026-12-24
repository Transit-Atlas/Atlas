import { useEffect, useMemo, useState } from 'react';
import type { Agency } from '../../../App';
import type { HoveredBranch, TimePeriod } from '../../../hooks/useIntervalStats';
import { LIVE_AGENCY_TIMEZONES } from '../../../../shared/livePollingConfig';
import { NOW_PERIOD, useNowPeriod } from '../../../utils/nowPeriod';
import { routeDirectionOverrides, buildDirectionGroups } from '../../../../shared/routeCardDirectionGroups';
import { buildCurrentRoute, routeCardFeedDates, routeVariantFamily } from '../../../../shared/routeCardRoute';
import { liveRouteKeyNow } from './liveRouteKeyNow';
import { useLiveRouteSchedule } from './useLiveRouteSchedule';
import { liveAgencyDayHour } from '../../../../shared/liveScheduledHeadway';
import type { RouteGroup, RouteLayerFn } from './types';

export function useLiveRouteCard(selectedGroup: Pick<RouteGroup, 'agencySlug' | 'routeShortName'> | null, selectedRoute: string | null, routeLayer: RouteLayerFn, agencies: Agency[]) {
  // CIV-2901 v3 (Ryan: "why are we not using the same code as in the regular app"): the route view is the map's own route
  // card (RouteCardHeadway), built by the map's own builders from the agency's route layer for today and the agency's
  // current period; Live's "Right now" and the vehicle list sit in the card's own section slot.
  const [hoveredBranch, setHoveredBranch] = useState<HoveredBranch | null>(null);
  // Also once the route's vehicles arrive: a link that opens a route (route=ttc::505) sets the route before its vehicles
  // load, and the card stayed on the whole day (no period picked, no period label) until the route was picked again.
  const selectedSlug = selectedGroup?.agencySlug ?? null;
  // CIV-6210: the card follows the shared Now clock in the agency's zone, as the rest of Live does, so a card left open moves on
  // with its "Right now" rows at a period boundary; a period picked on the card holds until the route changes.
  const [picked, setPicked] = useState<TimePeriod | null>(null);
  const nowPeriod = useNowPeriod(selectedSlug ? NOW_PERIOD : 'all', selectedSlug ? LIVE_AGENCY_TIMEZONES[selectedSlug] : null);
  const cardPeriod = picked ?? nowPeriod;
  const setCardPeriod = setPicked as (p: TimePeriod) => void;
  useEffect(() => {
    setPicked(null);
    setHoveredBranch(null);
  }, [selectedRoute, selectedSlug]);
  const routeCard = useMemo(() => {
    if (!selectedGroup) return null;
    const slug = selectedGroup.agencySlug;
    const fc = routeLayer(slug);
    const { day } = liveAgencyDayHour(slug);
    const key = liveRouteKeyNow(slug, fc, selectedGroup.routeShortName);
    if (!fc || !key) return null;
    const layer = { [slug]: fc };
    const currentRoute = buildCurrentRoute(key, layer, day, cardPeriod);
    if (!currentRoute) return null;
    const { directionLabels: labelOverrides, directionHeadsigns } = routeDirectionOverrides(agencies, slug, selectedGroup.routeShortName);
    const agency = agencies.find(a => a.slug === slug);
    return {
      slug, fc, agency, currentRoute,
      variantFamily: routeVariantFamily(currentRoute, layer, day, cardPeriod),
      directionGroups: buildDirectionGroups(currentRoute, cardPeriod, labelOverrides, directionHeadsigns),
      ...routeCardFeedDates(agency),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- nowPeriod: the day is re-read when the clock moves on (6 AM starts a new service day).
  }, [selectedGroup, routeLayer, agencies, cardPeriod, nowPeriod]);
  const { scheduledRowsFor, noTripsAt } = useLiveRouteSchedule(selectedGroup, routeLayer, agencies);
  return { cardPeriod, setCardPeriod, hoveredBranch, setHoveredBranch, routeCard, scheduledRowsFor, noTripsAt };
}
