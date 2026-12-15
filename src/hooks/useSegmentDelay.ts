import { useEffect, useState } from 'react';
import { liveCloudFetch } from '../lib/liveCloudFetch';
import { FEATURES } from '../../shared/config';
import { liveFollowsHere } from '../lib/liveFollowsHere';
import type { SegmentDelayData } from '../utils/segmentDelayView';

// One fetch per route, shared by the map overlay and the route card.
const cache = new Map<string, Promise<SegmentDelayData | null>>();

function load(slug: string, route: string): Promise<SegmentDelayData | null> {
  const key = `${slug}::${route}`;
  let p = cache.get(key);
  if (!p) {
    p = liveCloudFetch('segments', { agency: slug, route })
      .then(r => (r.ok ? (r.json() as Promise<Partial<SegmentDelayData> & { noData?: boolean; error?: unknown }>) : null))
      .then(j => (j && !j.noData && !j.error && Array.isArray(j.segments) ? (j as SegmentDelayData) : null))
      .catch(() => null);
    cache.set(key, p);
    p.then(d => { if (!d) cache.delete(key); });
  }
  return p;
}

/**
 * Archived "where vehicles lose time" stats for a live route (Live mode only), and whether the answer is in: settled is
 * false only while a route that has stats is still loading. `liveEnabled` stands in for Live mode where a caller reads
 * the local endpoints itself (#1750: Studio's route panel, on the dev server with Live switched off).
 */
export function useSegmentDelayStatus(
  slug: string | null | undefined,
  routeShortName: string | null | undefined,
  liveEnabled: boolean = FEATURES.live,
): { data: SegmentDelayData | null; settled: boolean } {
  const [loaded, setLoaded] = useState<{ key: string; data: SegmentDelayData | null } | null>(null);
  // CIV-3815, CIV-3825: every route Live follows (liveFollowsHere, the one list), not only the polled ones (TTC 7).
  const enabled = liveEnabled && !!slug && !!routeShortName && liveFollowsHere(slug, routeShortName);
  const key = `${slug}::${routeShortName}`;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    load(slug!, routeShortName!).then(d => { if (!cancelled) setLoaded({ key, data: d }); });
    return () => { cancelled = true; };
  }, [enabled, slug, routeShortName, key]);
  if (!enabled) return { data: null, settled: true };
  return loaded?.key === key ? { data: loaded.data, settled: true } : { data: null, settled: false };
}

