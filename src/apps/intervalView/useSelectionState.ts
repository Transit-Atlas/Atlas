import { rawParam, readUrlParam } from '../../../shared/urlSchema';
import { useOnDemandServiceSlugs } from '../../hooks/useOnDemandData';
import React, { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { routeKey, type HoveredBranch, type ShapeProperties } from '../../hooks/useIntervalStats';
import type { DayType } from '../../hooks/useIntervalStats';
import type { Agency } from '../../App';
import { FEATURES } from '../../../shared/config';
import { routeKeyForShortName, splitRouteKey } from '../../../shared/routeKey';
import { localDateIn } from '../../../shared/onDemandAvailability';
import { isMovedRoute, isMovedStop, movedRouteKeys, resolveRouteSelectionForDay, routeBackOn, routeOnAnyDay, type MissingRoute } from '../../utils/routeSelection';
import { parseStopBackTarget, resolveStopBack, STOP_BACK_PARAM, stopBackTarget, type StopBackRoute, type StopBackSnapshot, type StopBackTarget } from '../../utils/stopBack';
import { linkValueUnknown } from '../../utils/linkSelection';
import { useMissingLinkCard } from '../../hooks/useMissingLinkCard';
import { isInCardLayer } from '../../utils/cardLayer';
import type { IntervalProps } from './intervalProps';

export function useHoveredBranch() {
  const [hoveredBranch, setHoveredBranchState] = useState<HoveredBranch | null>(null);
  const hoverTimeoutRef = useRef<number | null>(null);
  const setHoveredBranch = useCallback((branch: HoveredBranch | null) => {
    if (hoverTimeoutRef.current !== null) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    if (branch === null) {
      hoverTimeoutRef.current = window.setTimeout(() => {
        setHoveredBranchState(null);
        hoverTimeoutRef.current = null;
      }, 50);
    } else {
      hoverTimeoutRef.current = window.setTimeout(() => {
        setHoveredBranchState(branch);
        hoverTimeoutRef.current = null;
      }, 80);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current !== null) clearTimeout(hoverTimeoutRef.current);
    };
  }, []);
  return { hoveredBranch, setHoveredBranch };
}

export function useStopBackTarget({ searchParams, selectedRoute, selectedStop, selectedAgencySlug, onDemandStopAgencySlug, searchFocused, onAgencyCardClose, setOnDemandStopAgencySlug, agencyCardRef }: {
  searchParams: URLSearchParams;
  selectedRoute: string | null;
  selectedStop: string | null;
  selectedAgencySlug: string | null | undefined;
  onDemandStopAgencySlug: string | null;
  searchFocused: boolean;
  onAgencyCardClose: (() => void) | undefined;
  setOnDemandStopAgencySlug: (slug: string | null) => void;
  agencyCardRef: React.RefObject<HTMLDivElement | null>;
}) {
  // The stop card's back link returns to the screen the stop was opened from (CIV-832). One always-on
  // capture listener notes what is open on every pointerdown, before any click handler changes it;
  // when a stop then opens, that note becomes the back link's target. The same listener closes an
  // open agency or on-demand card on any pointerdown outside it (panning the map included).
  const openSelectionRef = useRef({ route: selectedRoute, stop: selectedStop, agencySlug: selectedAgencySlug ?? null, onDemand: onDemandStopAgencySlug, searchFocused });
  useLayoutEffect(() => {
    openSelectionRef.current = { route: selectedRoute, stop: selectedStop, agencySlug: selectedAgencySlug ?? null, onDemand: onDemandStopAgencySlug, searchFocused };
  });
  const onAgencyCardCloseRef = useRef(onAgencyCardClose);
  useLayoutEffect(() => { onAgencyCardCloseRef.current = onAgencyCardClose; });
  const stopBackSnapshotRef = useRef<StopBackSnapshot | null>(null);
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const open = openSelectionRef.current;
      stopBackSnapshotRef.current = { route: open.route, agencySlug: open.agencySlug, onDemand: open.onDemand, searchFocused: open.searchFocused };
      if ((!open.agencySlug && !open.onDemand) || open.route || open.stop) return;
      if (agencyCardRef.current?.contains(e.target as Node) || isInCardLayer(e.target)) return;
      setOnDemandStopAgencySlug(null);
      onAgencyCardCloseRef.current?.();
    };
    // A stop opened from the keyboard (search Enter) has no pointer to go back to: it returns to the map.
    const onKeyDown = () => { stopBackSnapshotRef.current = null; };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [agencyCardRef, setOnDemandStopAgencySlug]);

  // When a stop opens from nothing, read the note once. A stop opened while another stop's card is
  // showing keeps that card's target: back never chains from stop to stop.
  // A link (or reload) that opens a stop keeps its back target from ?from= (CIV-919).
  const [stopBackTargetState, setStopBackTargetState] = useState<StopBackTarget | null>(() => (
    selectedStop ? parseStopBackTarget(readUrlParam(searchParams, rawParam(STOP_BACK_PARAM)) ?? null) : null
  ));
  const prevSelectedStopRef = useRef(selectedStop);
  useLayoutEffect(() => {
    const prev = prevSelectedStopRef.current;
    prevSelectedStopRef.current = selectedStop;
    if (selectedStop && !prev) {
      setStopBackTargetState(stopBackTarget(stopBackSnapshotRef.current));
      stopBackSnapshotRef.current = null;
    } else if (!selectedStop && prev) {
      setStopBackTargetState(null);
    }
  }, [selectedStop]);
  return stopBackTargetState;
}

export function useStopCardBack({ stopBackTargetState, agencies, layers, setSelectedStop, setSelectedRoute, setOnDemandStopAgencySlug, setSelectedAgencySlug }: {
  stopBackTargetState: StopBackTarget | null;
  agencies: Agency[];
  layers: Record<string, GeoJSON.FeatureCollection>;
  setSelectedStop: (stop: string | null) => void;
  setSelectedRoute: (route: string | null) => void;
  setOnDemandStopAgencySlug: (slug: string | null) => void;
  setSelectedAgencySlug: IntervalProps['setSelectedAgencySlug'];
}) {
  // The stop card's back link: its words and what it reopens (CIV-832).
  const stopBack = useMemo(() => {
    const findRoute = (key: string): StopBackRoute | null => {
      const { agencySlug, routeId } = splitRouteKey(key);
      const feature = layers[agencySlug]?.features.find(f => {
        const p = f.properties as ShapeProperties | null;
        return !!p && !p.stopId && String(p.routeId) === routeId;
      });
      if (!feature) return null;
      const p = feature.properties as ShapeProperties & { routeType?: number };
      return { routeShortName: p.routeShortName, routeLongName: p.routeLongName, routeType: p.routeType };
    };
    return resolveStopBack(stopBackTargetState, agencies, findRoute);
  }, [stopBackTargetState, agencies, layers]);
  const goBackFromStop = useCallback(() => {
    const target = stopBack.target;
    setSelectedStop(null);
    if (target.kind === 'route') setSelectedRoute(target.route);
    else if (target.kind === 'onDemand') setOnDemandStopAgencySlug(target.selection);
    else if (target.kind === 'agency') setSelectedAgencySlug?.(target.agencySlug);
  }, [stopBack.target, setSelectedAgencySlug, setOnDemandStopAgencySlug, setSelectedRoute, setSelectedStop]);
  const stopBackToAgency = stopBack.target?.kind === 'agency';
  const stopCardBack = useMemo(() => ({ to: stopBack.to, onClick: goBackFromStop, namesAgency: stopBackToAgency }), [stopBack.to, goBackFromStop, stopBackToAgency]);
  return stopCardBack;
}

export function useMissingSelection({ agencies, allAgencies, selectedRoute, selectedStop, selectedAgencySlug, searchFocused, onDemandStopAgencySlug, layers, day, clearMapSelection, onLiveRouteSelected, setSelectedRoute, setSelectedStop, setOnDemandStopAgencySlug, onMovedRoute }: {
  agencies: Agency[];
  allAgencies: Agency[] | undefined;
  selectedRoute: string | null;
  selectedStop: string | null;
  selectedAgencySlug: string | null | undefined;
  searchFocused: boolean;
  onDemandStopAgencySlug: string | null;
  layers: Record<string, GeoJSON.FeatureCollection>;
  day: DayType;
  clearMapSelection: () => void;
  onLiveRouteSelected: IntervalProps['onLiveRouteSelected'];
  setSelectedRoute: (route: string | null) => void;
  setOnDemandStopAgencySlug: (slug: string | null) => void;
  setSelectedStop: (stop: string | null) => void;
  /** A link's route or stop was found under another agency (CIV-7897). */
  onMovedRoute: (agencySlug: string) => void;
}) {
  // A route the card can't show (no service on this day, or not in the agency's data) says why in the card's place
  // (N17, N18) instead of the card vanishing; picking that route's day again brings the card back.
  const [missingRoute, setMissingRoute] = useState<MissingRoute | null>(null);
  // CIV-7897: a link's route that its agency no longer shows, being looked for under the agencies it shares routes with.
  const moved = useRef<{ from: string; at: string; next: string[] } | null>(null);
  // Links whose route, stop or on-demand value names no agency Atlas has, or isn't in the agency::id form (#1191).
  const linkCatalog = allAgencies ?? agencies;
  const onDemandSlugs = useOnDemandServiceSlugs();
  useEffect(() => {
    if (!selectedRoute) return;
    if (linkValueUnknown(selectedRoute, linkCatalog, 'route')) {
      // N18 in the card's place, and the bad value leaves the address bar.
      clearMapSelection();
      setMissingRoute({ key: selectedRoute, found: false });
      return;
    }
    const [slug] = selectedRoute.split('::');
    const fc = layers[slug];
    if (!fc) return;
    // #1882: in Live a link's route is Live's agency::short name (burlington::1), not the map's agency::route_id; it
    // becomes the map's key here, so it is handed to Live's card instead of reading "This route couldn't be found".
    if (onLiveRouteSelected && !fc.features.some(f => routeKey(f.properties as ShapeProperties) === selectedRoute)) {
      const byShortName = routeKeyForShortName(slug, fc.features, splitRouteKey(selectedRoute).routeId, day);
      if (byShortName && byShortName !== selectedRoute) { setSelectedRoute(byShortName); return; }
    }
    const looking = moved.current?.at === selectedRoute ? moved.current : null;
    const wrongRoute = !!looking && !isMovedRoute(looking.from, selectedRoute, linkCatalog, fc.features);
    const resolvedRoute = wrongRoute ? null : resolveRouteSelectionForDay(selectedRoute, slug, fc.features, day);
    if (looking && !wrongRoute) { moved.current = null; onMovedRoute(slug); }
    if (resolvedRoute && resolvedRoute !== selectedRoute) {
      setSelectedRoute(resolvedRoute);
    } else if (!resolvedRoute) {
      const { stoppedRoutes } = fc as { stoppedRoutes?: Parameters<typeof routeBackOn>[1] };
      const today = localDateIn(linkCatalog.find(a => a.slug === slug)?.timezone);
      const missing = wrongRoute ? { key: looking.from, found: false }
        : { key: selectedRoute, found: routeOnAnyDay(selectedRoute, fc.features), backOn: routeBackOn(selectedRoute, stoppedRoutes, today) };
      if (!missing.found && !missing.backOn) {
        const [at, ...next] = looking ? looking.next : movedRouteKeys(selectedRoute, linkCatalog);
        if (at) { moved.current = { from: looking?.from ?? selectedRoute, at, next }; setSelectedRoute(at); return; }
        if (looking) missing.key = looking.from;
      }
      moved.current = null; // the search is over: picking the other agency's own route next is not part of it
      clearMapSelection();
      setMissingRoute(missing);
    }
  }, [selectedRoute, layers, day, clearMapSelection, linkCatalog, onLiveRouteSelected, setSelectedRoute, onMovedRoute]);
  // CIV-7897: a link to a stop its agency no longer shows, because only a moved route used it, opens the same stop under the other agency.
  const movedStop = useRef<{ from: string; at: string; next: string[] } | null>(null);
  useEffect(() => {
    const [slug, stopId] = selectedStop?.split('::') ?? [];
    const fc = slug ? layers[slug] : undefined;
    if (!selectedStop || !stopId || !fc) return;
    const looking = movedStop.current?.at === selectedStop ? movedStop.current : null;
    if (looking && isMovedStop(looking.from, selectedStop, linkCatalog, fc.features)) { movedStop.current = null; onMovedRoute(slug); return; }
    if (!looking && (movedStop.current?.from === selectedStop || fc.features.some(f => (f.properties as { stopId?: string } | null)?.stopId === stopId))) return;
    const [at, ...next] = looking ? looking.next : movedRouteKeys(selectedStop, linkCatalog);
    const from = looking?.from ?? selectedStop;
    // Not there either: back to the link's own stop, whose card says it couldn't be found.
    if (at || looking) { movedStop.current = { from, at: at ?? '', next }; setSelectedStop(at ?? from); }
  }, [selectedStop, layers, linkCatalog, setSelectedStop, onMovedRoute]);
  // The same for a stop (N36) or an on-demand service: the note shows and the value leaves the address bar (#1191).
  const clearOnDemandLink = useCallback(() => setOnDemandStopAgencySlug(null), [setOnDemandStopAgencySlug]);
  const { missing: missingLinkCard, dismiss: dismissMissingLinkCard } = useMissingLinkCard({
    selectedStop,
    onDemandSelection: onDemandStopAgencySlug,
    catalog: linkCatalog,
    onDemandSlugs,
    onDemandEnabled: FEATURES.onDemand,
    clearSelection: clearMapSelection,
    clearOnDemand: clearOnDemandLink,
    otherSelectionOpen: !!(selectedRoute || selectedAgencySlug || searchFocused),
  });
  useEffect(() => {
    if (!missingRoute) return;
    if (selectedRoute || selectedStop || selectedAgencySlug || searchFocused) { setMissingRoute(null); return; }
    const [slug] = missingRoute.key.split('::');
    const fc = layers[slug];
    const resolvedRoute = fc ? resolveRouteSelectionForDay(missingRoute.key, slug, fc.features, day) : null;
    if (resolvedRoute) { setMissingRoute(null); setSelectedRoute(resolvedRoute); }
  }, [missingRoute, selectedRoute, selectedStop, selectedAgencySlug, searchFocused, layers, day, setSelectedRoute]);
  return { missingRoute, setMissingRoute, missingLinkCard, dismissMissingLinkCard };
}


export function useSelectionClearing({ setSelectedRoute, setSelectedStop, setDisambiguationRoutes, setHoveredBranch, setOnDemandStopAgencySlug, onAgencyCardClose, clearUserLocation, onMapDismiss }: {
  setSelectedRoute: (route: string | null) => void;
  setSelectedStop: (stop: string | null) => void;
  setDisambiguationRoutes: (routes: string[] | null) => void;
  setHoveredBranch: (branch: HoveredBranch | null) => void;
  setOnDemandStopAgencySlug: (slug: string | null) => void;
  onAgencyCardClose: IntervalProps['onAgencyCardClose'];
  clearUserLocation: () => void;
  onMapDismiss: IntervalProps['onMapDismiss'];
}) {
  const closeRouteAndStopCards = useCallback(() => {
    setSelectedRoute(null);
    setSelectedStop(null);
    setDisambiguationRoutes(null);
    setHoveredBranch(null);
  }, [setDisambiguationRoutes, setHoveredBranch, setSelectedRoute, setSelectedStop]);
  // An agency or on-demand card's "← Map" (CIV-929): closes the card, as a click on the map outside it does.
  const closeAgencyCard = useCallback(() => {
    setOnDemandStopAgencySlug(null);
    onAgencyCardClose?.();
  }, [onAgencyCardClose, setOnDemandStopAgencySlug]);
  const clearMapSelection = useCallback(() => {
    closeRouteAndStopCards();
    closeAgencyCard();
  }, [closeRouteAndStopCards, closeAgencyCard]);
  // The user dismissing the map's selection (empty-map click, Escape): clears it and tells any other
  // view's panel over the map to close the same way (History, #1031). Data-driven clears don't.
  const dismissMapSelection = useCallback(() => {
    clearMapSelection();
    // An empty-map click closes Near You too, not just a route opened from it.
    clearUserLocation();
    onMapDismiss?.();
  }, [clearMapSelection, clearUserLocation, onMapDismiss]);
  return { closeRouteAndStopCards, clearMapSelection, closeAgencyCard, dismissMapSelection };
}

/** Runs `onOpened` each time a panel goes from closed to open, not while it stays open. */
export function useWhenOpened(open: boolean, onOpened: () => void) {
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) onOpened();
    wasOpen.current = open;
  }, [open, onOpened]);
}

/** The "In view" list opening closes whatever is in its place: a card, or the note saying a card can't be shown (CIV-8040). */
export function useListClosesCards(open: boolean, { clearMapSelection, setMissingRoute, dismissMissingLinkCard }: {
  clearMapSelection: () => void;
  setMissingRoute: (missing: MissingRoute | null) => void;
  dismissMissingLinkCard: () => void;
}) {
  useWhenOpened(open, () => {
    clearMapSelection();
    setMissingRoute(null);
    dismissMissingLinkCard();
  });
}

export function useSelectionDismissEffects({ selectedRoute, selectedStop, disambiguationRoutes, selectedAgencySlug, onDemandStopAgencySlug, externalPanelOpen, setSearchFocused, dismissMapSelection }: {
  selectedRoute: string | null;
  selectedStop: string | null;
  disambiguationRoutes: string[] | null;
  selectedAgencySlug: string | null | undefined;
  onDemandStopAgencySlug: string | null;
  externalPanelOpen: boolean;
  setSearchFocused: IntervalProps['setSearchFocused'];
  dismissMapSelection: () => void;
}) {
  // Route card is hidden while search is focused — blur so the card appears on map select.
  useEffect(() => {
    if (selectedRoute) setSearchFocused?.(false);
  }, [selectedRoute, setSearchFocused]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (!selectedRoute && !selectedStop && !disambiguationRoutes?.length && !selectedAgencySlug && !onDemandStopAgencySlug && !externalPanelOpen) return;
      dismissMapSelection();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedRoute, selectedStop, disambiguationRoutes, selectedAgencySlug, onDemandStopAgencySlug, externalPanelOpen, dismissMapSelection]);
}
