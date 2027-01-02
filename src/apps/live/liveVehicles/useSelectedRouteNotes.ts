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
import { liveAgencyDayHour, liveScheduledHeadway, liveTimetableNow } from '../../../../shared/liveScheduledHeadway';
import { STUDIO_ROUTE_PANEL_PENDING } from '../../../../shared/liveWording';
import { capitalizeFirst, headwayAbout, headwayEvery } from '../../../utils/headwayText';
import { useNowSec } from '../../../hooks/useNowSec';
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

/** What the timetable says of the route now (liveTimetableNow); 'loading' until the agency's routes have loaded, null for a schedule long over (CIV-4443). */
export type TimetableNow = ReturnType<typeof liveTimetableNow> | 'loading';
export function timetableNowOrLoading(geo: GeoJSON.FeatureCollection | null | undefined, slug: string, routeShortName: string, agencies: readonly Agency[]): TimetableNow {
  if (agencies.some(a => a.slug === slug && scheduleEndedLong(a))) return null;
  return geo ? liveTimetableNow(geo, slug, routeShortName) : 'loading';
}

/**
 * Why a route has no vehicle to show, for main Live and Studio's Live alike (CIV-6222: Studio said "No TTC 86 vehicles are running
 * right now" while ten were out, because Live didn't read that route's vehicles). A route Live doesn't read says so, with the
 * routes it does. One the timetable has not running now says that, with its next trip (CIV-5788's line; CIV-6392: Live said
 * "No Spokane Transit 1 vehicles are running right now." where Studio said "Not running right now."). Only a route it reads, on
 * a feed that answered, that the timetable can't speak for, says none is running.
 */
export function liveRouteEmptyNoteFor(agencyName: string, slug: string, routeShortName: string, feedFailed: boolean, timetable: TimetableNow = null): string {
  if (!liveFollowsHere(slug, routeShortName)) {
    const followed = LIVE_POLLING_ROUTES.filter(r => r.slug === slug).map(r => r.displayRouteShortName);
    return liveRouteEmptyNotice(agencyName, routeShortName, false, followed, false, liveRecordingDays(slug));
  }
  if (!feedFailed && timetable != null) {
    // A route the timetable has running now with no vehicle in the feed has no reading, never "none running" (the TTC's
    // subway lines: the feed sends no subway trains, every 4 to 5 min by schedule). Nor while the timetable is still
    // loading, so it can't tell yet: Studio said none of TTC 1 were running until it had.
    return timetable === 'running' || timetable === 'loading' ? STUDIO_ROUTE_PANEL_PENDING.noReading : timetable.line;
  }
  return liveRouteEmptyNotice(agencyName, routeShortName, true, [], feedFailed);
}

/** A route picked (from a link or the address) that has no card: say why, never show nothing. */
export function useRequestedRouteNote(selectedRoute: string | null, selectedGroup: RouteGroup | null, isLoading: boolean, agencies: Agency[], errorBySlug: Feeds['errorBySlug'], routeLayer: RouteLayerFn) {
  const open = !!selectedRoute && !selectedGroup && !isLoading;
  // The timetable's line names the next trip, so it is read again each minute.
  const minute = Math.floor(useNowSec(60_000, [open], open) / 60_000);
  return useMemo((): string | null => {
    if (!selectedRoute || !open) return null;
    const { agencySlug: slug, routeId: routeShortName } = splitRouteKey(selectedRoute);
    return liveRouteEmptyNoteFor(agencyNameBySlug(agencies, slug), slug, routeShortName, errorBySlug[slug] != null, timetableNowOrLoading(routeLayer(slug), slug, routeShortName, agencies));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- minute: the clock the timetable is read at.
  }, [selectedRoute, open, agencies, errorBySlug, routeLayer, minute]);
}
