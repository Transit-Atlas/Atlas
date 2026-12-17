import { useCallback } from 'react';
import type { Agency } from '../../../App';
import { scheduleEndedLong } from '../../../../shared/feedAvailability';
import { liveNotRunningNow, liveScheduledRowsNow } from '../../../../shared/liveScheduledHeadway';
import type { RouteGroup, RouteLayerFn } from './types';

/**
 * What the timetable says about a route now, for its live card on both pages, Live and Studio's (CIV-6304: Studio built its own,
 * without the 90-day rule, so it kept comparing live buses with a schedule long over). Null for an agency whose schedule ended
 * over 90 days ago (CIV-4443) and with no route open.
 */
export function useLiveRouteSchedule(route: Pick<RouteGroup, 'agencySlug' | 'routeShortName'> | null, routeLayer: RouteLayerFn, agencies: Agency[]) {
  const known = route && !agencies.some(a => a.slug === route.agencySlug && scheduleEndedLong(a)) ? route : null;
  const slug = known?.agencySlug ?? null, name = known?.routeShortName ?? null;
  // Each direction's own destination rows for "Right now" (CIV-2045), every direction at once.
  const scheduledRowsFor = useCallback((directionId: number, label: string) => (
    slug && name != null ? liveScheduledRowsNow(routeLayer(slug), agencies, slug, name, { directionId, label }) : null
  ), [slug, name, routeLayer, agencies]);
  // CIV-5765: the card's no-trips line when the route has none in this part of the day.
  const noTripsAt = useCallback((ms: number) => (
    slug && name != null ? liveNotRunningNow(routeLayer(slug), slug, name, new Date(ms)) : null
  ), [slug, name, routeLayer]);
  return { scheduledRowsFor, noTripsAt };
}
