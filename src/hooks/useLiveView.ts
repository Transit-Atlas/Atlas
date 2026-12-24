import { useEffect, useRef } from 'react';
import type { LiveVehicle } from '../context/LiveVehiclesMapOverlay';
import { syncUrlParams } from '../../shared/syncUrlParams';
import { LIVE_MAP_URL, currentSearch, linkUpdate, readLink } from '../../shared/urlSchema';
import { buildRouteKey, splitRouteKey } from '../../shared/routeKey';
import { liveFollowsHere } from '../lib/liveFollowsHere';

/**
 * Live's view state in the URL so a shared link reopens it: the route, the vehicle whose card is
 * open (not the vehicle the map is centred on) and the vehicle-list direction (the route card
 * keeps its own p, dir, stretch and view).
 * The vehicle card and direction are restored once the linked route is open.
 * CIV-6002: Studio's Live page keeps the same two; its route is in the address itself, so it passes no selectedRoute.
 */
export function useLiveViewUrl({ active, selectedRoute, cardVehicleId, selectedDirection, selectedGroup, pendingRouteRef, onRestore }: {
  active: boolean;
  selectedRoute?: string | null;
  cardVehicleId: string | null;
  selectedDirection: string | null;
  selectedGroup: { vehicles: LiveVehicle[] } | null;
  pendingRouteRef?: React.RefObject<string | null>;
  onRestore: (vehicle: LiveVehicle | null, group: string | null) => void;
}) {
  const restoreRef = useRef(active ? (() => {
    const link = readLink(currentSearch(), LIVE_MAP_URL);
    return { vehicle: link.vehicle ?? null, group: link.group ?? null };
  })() : null);
  useEffect(() => {
    if (!active || pendingRouteRef?.current) return;
    syncUrlParams(linkUpdate(LIVE_MAP_URL, { ...(selectedRoute === undefined ? {} : { route: selectedRoute }), vehicle: cardVehicleId, group: selectedDirection }));
  }, [active, selectedRoute, cardVehicleId, selectedDirection, pendingRouteRef]);
  // Studio's Live is a page of its own: leaving it (Fleet, the map) takes them out of the address. Main Live stays mounted.
  const ownPage = selectedRoute === undefined;
  useEffect(() => (ownPage ? () => syncUrlParams(linkUpdate(LIVE_MAP_URL, { vehicle: null, group: null })) : undefined), [ownPage]);
  useEffect(() => {
    const r = restoreRef.current;
    if (!r || !selectedGroup) return;
    restoreRef.current = null;
    onRestore(r.vehicle ? selectedGroup.vehicles.find(x => x.id === r.vehicle) ?? null : null, r.group);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroup]);
}

/**
 * A route handed over from the main map or a link: open it now when its agency is in view,
 * otherwise fly there and open it once the agency comes into view.
 */
export function useLiveRouteRequest({ active, routeRequest, visibleSlugs, pendingRouteRef, open, flyTo }: {
  active: boolean;
  routeRequest: { slug: string; routeShortName: string; ts: number } | null;
  visibleSlugs: string[];
  pendingRouteRef: React.MutableRefObject<string | null>;
  open: (key: string) => void;
  flyTo: (slug: string) => void;
}) {
  // CIV-4911: each request is handled once; Live opening again later with the same request never flies the map back to it.
  const handledRef = useRef<number | null>(null);
  // CIV-6448: a Live link's own route (?route=ttc::504, Live's key) opens as soon as its agency is in view. Handed over by
  // the main map, it waited for the map's copy of the agency's routes, which joins the map in a deferred batch: a linked
  // TTC 504 opened about 10 s after its vehicles were in (the file had arrived at 3 s), on Studio's Live at about 1 s.
  const linkedRef = useRef<string | null>(active ? (() => {
    const key = readLink(currentSearch(), LIVE_MAP_URL).route;
    if (!key) return null;
    const { agencySlug, routeId } = splitRouteKey(key);
    return agencySlug && routeId && liveFollowsHere(agencySlug, routeId) ? key : null;
  })() : null);
  // The link's route once opened, so the map's later hand-over of the same route is not a second request.
  const openedLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !routeRequest || handledRef.current === routeRequest.ts) return;
    handledRef.current = routeRequest.ts;
    const key = buildRouteKey(routeRequest.slug, routeRequest.routeShortName);
    if (key === openedLinkRef.current || key === linkedRef.current) {
      linkedRef.current = null;
      if (key === openedLinkRef.current) { openedLinkRef.current = null; return; }
    }
    openedLinkRef.current = null;
    if (visibleSlugs.includes(routeRequest.slug)) {
      pendingRouteRef.current = null;
      open(key);
      return;
    }
    pendingRouteRef.current = key;
    flyTo(routeRequest.slug);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, routeRequest]);
  useEffect(() => {
    const linked = linkedRef.current;
    if (active && linked && !pendingRouteRef.current && visibleSlugs.includes(splitRouteKey(linked).agencySlug)) {
      linkedRef.current = null;
      openedLinkRef.current = linked;
      open(linked);
      return;
    }
    const pending = pendingRouteRef.current;
    if (pending && visibleSlugs.includes(splitRouteKey(pending).agencySlug)) {
      pendingRouteRef.current = null;
      open(pending);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleSlugs]);
}
