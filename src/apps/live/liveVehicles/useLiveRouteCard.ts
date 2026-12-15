import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Agency } from '../../../App';
import type { HoveredBranch, TimePeriod } from '../../../hooks/useIntervalStats';
import { periodKeyForHour } from '../../../../shared/config';
import { routeDirectionOverrides, buildDirectionGroups } from '../../../../shared/routeCardDirectionGroups';
import { buildCurrentRoute, routeCardFeedDates, routeVariantFamily } from '../../../../shared/routeCardRoute';
import { scheduleEndedLong } from '../../../../shared/feedAvailability';
import { liveRouteKeyNow } from './liveRouteKeyNow';
import { liveAgencyDayHour, liveNotRunningNow, liveScheduledRowsNow } from '../../../../shared/liveScheduledHeadway';
import { agencyHour } from '../components/LiveRoutePerformance';
import type { RouteGroup, RouteLayerFn } from './types';

export function useLiveRouteCard(selectedGroup: Pick<RouteGroup, 'agencySlug' | 'routeShortName'> | null, selectedRoute: string | null, routeLayer: RouteLayerFn, agencies: Agency[]) {
  // CIV-2901 v3 (Ryan: "why are we not using the same code as in the regular app"): the route view is the map's own route
  // card (RouteCardHeadway), built by the map's own builders from the agency's route layer for today and the agency's
  // current period; Live's "Right now" and the vehicle list sit in the card's own section slot.
  const [cardPeriod, setCardPeriod] = useState<TimePeriod>('all');
  const [hoveredBranch, setHoveredBranch] = useState<HoveredBranch | null>(null);
  // Also once the route's vehicles arrive: a link that opens a route (route=ttc::505) sets the route before its vehicles
  // load, and the card stayed on the whole day (no period picked, no period label) until the route was picked again.
  const selectedSlug = selectedGroup?.agencySlug ?? null;
  useEffect(() => {
    setCardPeriod(selectedSlug ? (periodKeyForHour(agencyHour(selectedSlug)) ?? 'all') : 'all');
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
  }, [selectedGroup, routeLayer, agencies, cardPeriod]);
  // Each direction's own destination rows for "Right now" (CIV-2045), every direction at once.
  // CIV-4443: no scheduled rows for an agency whose schedule has been over 90 days ended.
  const scheduledRowsFor = useCallback((directionId: number, label: string) => (
    selectedGroup && !agencies.some(a => a.slug === selectedGroup.agencySlug && scheduleEndedLong(a)) ? liveScheduledRowsNow(routeLayer(selectedGroup.agencySlug), agencies, selectedGroup.agencySlug, selectedGroup.routeShortName, { directionId, label }) : null
  ), [selectedGroup, routeLayer, agencies]);
  // CIV-5765: the card's no-trips line when the route has none in this part of the day (none for a long-ended schedule).
  const noTripsAt = useCallback((ms: number) => (
    selectedGroup && !agencies.some(a => a.slug === selectedGroup.agencySlug && scheduleEndedLong(a)) ? liveNotRunningNow(routeLayer(selectedGroup.agencySlug), selectedGroup.agencySlug, selectedGroup.routeShortName, new Date(ms)) : null
  ), [selectedGroup, routeLayer, agencies]);
  return { cardPeriod, setCardPeriod, hoveredBranch, setHoveredBranch, routeCard, scheduledRowsFor, noTripsAt };
}
