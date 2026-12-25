import { useCallback, useEffect, useRef } from 'react';
import { historyRouteFromRouteKey } from '../utils/historyOpen';
import { noteMapLink } from '../utils/mapLinkAfterReload';
import { splitRouteKey } from '../../shared/routeKey';
import { parseHistoryUrlState } from '../../shared/shareUrlState';
import { MAP_URL, currentSearch, readUrlParam } from '../../shared/urlSchema';

type Layers = Record<string, { features: readonly { properties?: { routeId?: unknown; routeShortName?: unknown } | null }[] }>;

/**
 * A regular map route link (route=agency::routeId) opens that route in History too, read through the
 * agency's loaded map routes (#1028 item 24). History's own route links (hroute, rq, rmode) win; an agency link
 * alone keeps the map's route when it is on that agency (CIV-6349).
 * The key is read as History opens: the map drops its route param once it leaves the frequency view,
 * and the tab switch drops the URL's params, so `noteHistorySwitch` keeps the map's route at the click.
 * The agency opens at once (its map routes may not be loaded: the map can be elsewhere, and opening
 * the agency brings it there); the route follows once they load.
 */
export function useHistoryRouteLink({ inHistory, layers, openRoute, keptMapLink = null }: {
  inHistory: boolean;
  layers: Layers;
  openRoute: (target: { slug: string; routeShortName: string }) => void;
  /** The map's link kept over a reload (mapLinkAfterReload). */
  keptMapLink?: string | null;
}) {
  const pendingKeyRef = useRef<string | null>(null);
  const routeAtSwitchRef = useRef<string | null>(keptMapLink === null ? null : readUrlParam(keptMapLink, MAP_URL.route) ?? null);
  const wasInHistoryRef = useRef(false);

  const noteHistorySwitch = useCallback(() => {
    noteMapLink(currentSearch());
    routeAtSwitchRef.current = readUrlParam(currentSearch(), MAP_URL.route) ?? null;
  }, []);

  useEffect(() => {
    if (inHistory && !wasInHistoryRef.current) {
      // CIV-6349: History's own route links (hroute, rq, rmode) win; else the map's ?route= (or the route open when History was opened),
      // also beside an agency link (?agency= or ?operator=) when the route is on that agency.
      const search = currentSearch();
      const linked = parseHistoryUrlState(search);
      const mapRoute = readUrlParam(search, MAP_URL.route) ?? routeAtSwitchRef.current;
      const ownRoute = !!(linked.route || linked.routeQuery || linked.routeMode);
      pendingKeyRef.current = ownRoute || !mapRoute || (linked.agency && splitRouteKey(mapRoute).agencySlug !== linked.agency) ? null : mapRoute;
      routeAtSwitchRef.current = null;
      const linkedSlug = pendingKeyRef.current ? splitRouteKey(pendingKeyRef.current).agencySlug : '';
      if (linkedSlug) openRoute({ slug: linkedSlug, routeShortName: '' });
    }
    wasInHistoryRef.current = inHistory;
    const key = pendingKeyRef.current;
    if (!inHistory || !key) return;
    const layer = layers[splitRouteKey(key).agencySlug];
    if (!layer) return; // waits for the agency's map data
    pendingKeyRef.current = null;
    const target = historyRouteFromRouteKey(key, layer.features);
    if (target) openRoute(target);
  }, [inHistory, layers, openRoute]);

  return { noteHistorySwitch };
}
