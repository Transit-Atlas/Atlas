import { useMemo } from 'react';
import type { Agency } from '../../../App';
import { LIVE_POLLING_ROUTES } from '../../../../shared/livePollingConfig';
import { liveFollowsHere } from '../../../lib/liveFollowsHere';
import { agencyNameBySlug } from '../../../../shared/agencyName';
import { periodKeyForHour } from '../../../../shared/config';
import { routeDirectionOverrides } from '../../../../shared/routeCardDirectionGroups';
import { splitRouteKey } from '../../../../shared/routeKey';
import { liveRouteKeyNow } from './liveRouteKeyNow';
import { liveRouteEmptyNotice } from '../../../../shared/noticeCopy';
import { liveRecordingDays } from '../../../../shared/liveRecorderFeeds';
import { scheduleEndedLong } from '../../../../shared/feedAvailability';
import { liveAgencyDayHour, liveScheduledHeadway } from '../../../../shared/liveScheduledHeadway';
import { capitalizeFirst, headwayAbout, headwayEvery } from '../../../utils/headwayText';
import type { useLiveFeeds } from '../../../hooks/useLiveFeeds';
import type { RouteGroup, RouteLayerFn } from './types';

type Feeds = ReturnType<typeof useLiveFeeds>;

/** Observed vs scheduled headway line for the selected route ("Every ~7 min · scheduled every 6 min"). */
export function useSelectedRouteHeadwayLine(selectedGroup: RouteGroup | null, headwaysBySlug: Feeds['headwaysBySlug'], routeLayer: RouteLayerFn, agencies: Agency[]) {
  return useMemo((): string | null => {
    if (!selectedGroup) return null;
    const observed = headwaysBySlug[selectedGroup.agencySlug]?.[selectedGroup.routeShortName];
    if (!observed || observed.samples < 3) return null;
    const gap = Math.round(observed.gapMin);

    // The route card's own number for the picked direction (#1234): pooled branches read as the card does.
    const fc = routeLayer(selectedGroup.agencySlug);
    const now = liveAgencyDayHour(selectedGroup.agencySlug);
    const routeKey = liveRouteKeyNow(selectedGroup.agencySlug, fc, selectedGroup.routeShortName);
    // CIV-4443: a long-ended schedule gives no scheduled figure; the observed gap stays.
    const ended = agencies.find(a => a.slug === selectedGroup.agencySlug);
    const scheduled = fc && routeKey && !(ended && scheduleEndedLong(ended))
      ? liveScheduledHeadway(
        fc, routeKey, now.day, periodKeyForHour(now.hour) ?? 'all', null,
        routeDirectionOverrides(agencies, selectedGroup.agencySlug, selectedGroup.routeShortName), null,
      )
      : null;

    return scheduled != null
      ? `${capitalizeFirst(headwayAbout(gap))} · scheduled ${headwayEvery(Math.round(scheduled))}`
      : capitalizeFirst(headwayAbout(gap));
  }, [selectedGroup, headwaysBySlug, routeLayer, agencies]);
}

/** A route picked (from a link or the address) that has no card: say why, never show nothing. */
export function useRequestedRouteNote(selectedRoute: string | null, selectedGroup: RouteGroup | null, isLoading: boolean, agencies: Agency[], errorBySlug: Feeds['errorBySlug']) {
  return useMemo((): string | null => {
    if (!selectedRoute || selectedGroup || isLoading) return null;
    const { agencySlug: slug, routeId: routeShortName } = splitRouteKey(selectedRoute);
    const agencyName = agencyNameBySlug(agencies, slug);
    if (!liveFollowsHere(slug, routeShortName)) {
      const followed = LIVE_POLLING_ROUTES.filter(r => r.slug === slug).map(r => r.displayRouteShortName);
      return liveRouteEmptyNotice(agencyName, routeShortName, false, followed, false, liveRecordingDays(slug));
    }
    return liveRouteEmptyNotice(agencyName, routeShortName, true, [], errorBySlug[slug] != null);
  }, [selectedRoute, selectedGroup, isLoading, agencies, errorBySlug]);
}
