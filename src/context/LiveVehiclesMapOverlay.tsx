import React, { createContext, useContext, useState, useMemo, useCallback } from 'react';
import type { LiveAgencyFeed } from '../../shared/liveStatus';
import type { NetworkGapsNow } from '../../shared/liveGapsNow';
import type { MapFocus } from '../utils/routeFocus';

export type { LiveVehicle } from '../../shared/liveTypes';
import type { LiveVehicle } from '../../shared/liveTypes';

export interface LiveVehiclesMapOverlay {
  vehicles: LiveVehicle[];
  focusedVehicle?: { id: string; lat: number; lon: number; ts: number } | null;
  // One-shot fly to a vehicle clicked in the list; ts re-triggers repeat clicks. Never zooms out below street level.
  vehicleFly?: { lat: number; lon: number; ts: number } | null;
  /** One-shot fly to a stop opened from a vehicle card, framed as a vehicle fly is; the page asks only when the stop is off screen. */
  stopFly?: { lat: number; lon: number; ts: number } | null;
  /** CIV-5301: the vehicle Follow keeps the map centred on (the open card's, while Follow is on); null when off. */
  followVehicle?: { agencySlug: string; id: string } | null;
  /** CIV-5301: the map was dragged while following: the page turns Follow off. */
  onFollowEnd?: () => void;
  /** The vehicle whose card is open, if any: its frame wins over the route's (useSelectionFraming). */
  vehicleCardId?: string | null;
  /**
   * The picked route in the map's own key form (slug::routeId), so the map's shared selected-route styling and
   * framing draw it exactly like a route picked on the regular map.
   */
  mapRouteKey?: string | null;
  /**
   * CIV-6108: the picked route in mapRouteKey form when it arrived from a link hand-off (useLiveRouteRequest),
   * else null: on a positioned link, opening it keeps the link's map position (useSelectionFraming).
   */
  linkRouteKey?: string | null;
  /** Live's card over the map: route, place and vehicle framing keep clear of it (routeFraming cardFramePadding). */
  cardRef?: React.RefObject<HTMLElement | null>;
  /** What stays at full strength on the vehicle layer: the picked route, or one of its directions. */
  focus?: MapFocus | null;
  // One-shot request to fly the map to a coverage area: [w, s, e, n] bounds,
  // landing at ≥ minZoom so live tracking activates. ts re-triggers repeat clicks.
  focusArea?: { bounds: [number, number, number, number]; minZoom?: number; ts: number } | null;
  // Map click while Live is open: the vehicle under the pointer, if any.
  /** `vehicles`: every vehicle dot under the click (empty when the click missed them all). */
  onMapClick?: (lonLat: [number, number], vehicles: LiveVehicle[], toleranceM: number) => void;
  /** CIV-6107: each agency's gaps-now answer, for the map lines' live colours: main Live while it is on, Studio's Live
   * while it shows Frequency now (its own lines draw over these). In main Live, absent means no reading yet: every line grey. */
  gapsByAgency?: Record<string, NetworkGapsNow>;
  /** CIV-6094: the routes a picked mode pill leaves on the map's lines (Studio's Live); null for every route. Kept by identity. */
  onlyRoutes?: { agencySlug: string; names: readonly string[] } | null;
}

interface ContextValue {
  overlay: LiveVehiclesMapOverlay | null;
  setOverlay: (overlay: LiveVehiclesMapOverlay | null) => void;
}

const LiveVehiclesMapOverlayContext = createContext<ContextValue | null>(null);

/**
 * CIV-1768 (Ryan: "where the 'loading' pill on the regular map usually is"): when every Live feed in view
 * has failed, the time of Live's next try (epoch ms), for the map's loading pill. Its own context, so a
 * tick doesn't redraw the vehicle layer.
 */
interface LiveFeedsDownValue {
  retryAt: number | null;
  setRetryAt: (at: number | null) => void;
  /** CIV-2084: the agencies in view as Live last polled them, for the status pill; null while Live is closed. */
  feeds: readonly LiveAgencyFeed[] | null;
  setFeeds: (feeds: readonly LiveAgencyFeed[] | null) => void;
  /** CIV-3237: whether the list the Live button opens is open (the button is in the map's bottom bar, the list in Live's card column). */
  listOpen: boolean;
  setListOpen: (open: boolean) => void;
}
const LiveFeedsDownContext = createContext<LiveFeedsDownValue>({ retryAt: null, setRetryAt: () => {}, feeds: null, setFeeds: () => {}, listOpen: false, setListOpen: () => {} });
export const useLiveFeedsDown = () => useContext(LiveFeedsDownContext);

export function LiveVehiclesMapOverlayProvider({ children }: { children: React.ReactNode }) {
  const [overlay, setOverlayState] = useState<LiveVehiclesMapOverlay | null>(null);
  const setOverlay = useCallback((o: LiveVehiclesMapOverlay | null) => setOverlayState(o), []);
  const value = useMemo(() => ({ overlay, setOverlay }), [overlay, setOverlay]);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [feeds, setFeeds] = useState<readonly LiveAgencyFeed[] | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const feedsDown = useMemo(() => ({ retryAt, setRetryAt, feeds, setFeeds, listOpen, setListOpen }), [retryAt, feeds, listOpen]);
  return (
    <LiveVehiclesMapOverlayContext.Provider value={value}>
      <LiveFeedsDownContext.Provider value={feedsDown}>
        {children}
      </LiveFeedsDownContext.Provider>
    </LiveVehiclesMapOverlayContext.Provider>
  );
}

export function useLiveVehiclesMapOverlay() {
  const ctx = useContext(LiveVehiclesMapOverlayContext);
  if (!ctx) throw new Error('useLiveVehiclesMapOverlay must be used within LiveVehiclesMapOverlayProvider');
  return ctx;
}
