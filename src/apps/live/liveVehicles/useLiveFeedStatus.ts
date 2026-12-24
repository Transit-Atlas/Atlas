import { useEffect, useMemo } from 'react';
import type { Agency } from '../../../App';
import { useLiveFeedsDown } from '../../../context/LiveVehiclesMapOverlay';
import type { useViewport } from '../../../context/ViewportContext';
import { useLiveFeeds } from '../../../hooks/useLiveFeeds';
import { LIVE_AGENCY_BBOXES } from '../../../../shared/livePollingConfig';
import { agencyNameBySlug } from '../../../../shared/agencyName';
import { newestReportSec, type LiveAgencyFeed } from '../../../../shared/liveStatus';
import { ELIGIBLE_SLUGS, MIN_LIVE_ZOOM } from './constants';

type Viewport = ReturnType<typeof useViewport>;

type Feeds = ReturnType<typeof useLiveFeeds>;

/** Whether an agency's first poll has answered: with its vehicles, or with a failed poll. */
export const feedAnswered = (slug: string, vehiclesBySlug: Feeds['vehiclesBySlug'], errorBySlug: Feeds['errorBySlug']): boolean =>
  vehiclesBySlug[slug] != null || errorBySlug[slug] != null;

/**
 * CIV-6440: whether any of these agencies is still waiting for its first poll, so its routes aren't in the list yet. A poll
 * that has ended counts as answered however it ended: an agency the cloud reader doesn't record (404) sets no vehicles and no
 * error, and without this the list read "Loading live vehicles…" for good instead of saying no route matches.
 */
export const anyFeedUnanswered = (slugs: readonly string[], vehiclesBySlug: Feeds['vehiclesBySlug'], errorBySlug: Feeds['errorBySlug'], loadingBySlug: Feeds['loadingBySlug']): boolean =>
  slugs.some(slug => !feedAnswered(slug, vehiclesBySlug, errorBySlug) && loadingBySlug[slug] !== false);

/**
 * CIV-2084: each of these agencies as last polled (its newest vehicle report, or a failed poll), handed to the map's status
 * pill, for Live and Studio's Live page alike (CIV-5999). An agency whose first poll hasn't answered yet is left out until it does.
 */
export function useStatusFeeds(active: boolean, agencies: Agency[], slugs: readonly string[], vehiclesBySlug: Feeds['vehiclesBySlug'], errorBySlug: Feeds['errorBySlug']) {
  const { setFeeds } = useLiveFeedsDown();
  const statusFeeds = useMemo<LiveAgencyFeed[] | null>(() => (!active ? null : slugs
    .filter(slug => feedAnswered(slug, vehiclesBySlug, errorBySlug))
    .map(slug => ({ slug, name: agencyNameBySlug(agencies, slug), newestSec: newestReportSec(vehiclesBySlug[slug] ?? []), failed: errorBySlug[slug] != null }))),
  [active, slugs, vehiclesBySlug, errorBySlug, agencies]);
  useEffect(() => { setFeeds(statusFeeds); }, [statusFeeds, setFeeds]);
  useEffect(() => () => setFeeds(null), [setFeeds]);
  return statusFeeds;
}

/** The agencies in view, their polled feeds, and each one's status handed to the map's status pill. */
export function useLiveFeedStatus(active: boolean, agencies: Agency[], bounds: Viewport['bounds'], zoom: Viewport['zoom']) {
  const isZoomedIn = zoom !== null && zoom >= MIN_LIVE_ZOOM;

  // Which agency slugs are currently in the viewport
  const visibleSlugs = useMemo(() => {
    if (!bounds || !isZoomedIn) return [];
    return Object.entries(LIVE_AGENCY_BBOXES)
      .filter(([slug, [w, s, e, n]]) =>
        ELIGIBLE_SLUGS.has(slug) &&
        bounds.e > w && bounds.w < e &&
        bounds.n > s && bounds.s < n
      )
      .map(([slug]) => slug);
  }, [bounds, isZoomedIn]);

  const visibleSlugKey = useMemo(() => [...visibleSlugs].sort().join(','), [visibleSlugs]);

  const { vehiclesBySlug, headwaysBySlug, loadingBySlug, errorBySlug, degradedBySlug, nextPollAt } = useLiveFeeds(active, visibleSlugs, visibleSlugKey);
  const statusFeeds = useStatusFeeds(active, agencies, visibleSlugs, vehiclesBySlug, errorBySlug);

  return { isZoomedIn, visibleSlugs, vehiclesBySlug, headwaysBySlug, loadingBySlug, errorBySlug, degradedBySlug, nextPollAt, statusFeeds };
}
