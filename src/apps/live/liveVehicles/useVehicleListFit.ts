import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { mergeIntoCardRows, orderAlongRoute } from '../../../../shared/liveGrouping';
import type { RouteId, RouteLayerFn } from './types';

interface Args {
  destination: string | null;
  vehiclesByDirection: ReturnType<typeof mergeIntoCardRows> | null;
  listVehicles: LiveVehicle[];
  selectedGroup: RouteId | null;
  routeLayer: RouteLayerFn;
  selectedRoute: string | null;
  selectedDirection: string | null;
  /** False where the panel scrolls (Studio's, with the week's figures under the card): every vehicle is listed (CIV-5994). */
  fit?: boolean;
}

export function useVehicleListFit({ destination, vehiclesByDirection, listVehicles, selectedGroup, routeLayer, selectedRoute, selectedDirection, fit = true }: Args) {
  // CIV-1125 option D: how many vehicle rows fit in the card without it scrolling.
  // Listed along the route, first stop to last, so a cut-off is always the vehicles nearest the end (Ryan, CIV-1125).
  const allListed = useMemo(() => {
    const list = destination ? (vehiclesByDirection?.get(destination) ?? []) : listVehicles;
    const fc = selectedGroup ? routeLayer(selectedGroup.agencySlug) : undefined;
    return fc && selectedGroup ? orderAlongRoute(list, fc.features, selectedGroup.routeShortName) : list;
  }, [destination, vehiclesByDirection, listVehicles, selectedGroup, routeLayer]);
  const [fitCount, setFitCount] = useState<number | null>(null);
  // CIV-2901: the route card's vehicle list, closed until "N vehicles ›" is tapped; a new route or direction closes it.
  const [vehiclesOpen, setVehiclesOpen] = useState(false);
  useEffect(() => { setVehiclesOpen(false); }, [selectedRoute, selectedDirection]);
  const vehicleListRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setFitCount(null); }, [selectedRoute, selectedDirection, allListed.length]);
  // A taller window may fit them all again: measure afresh.
  useEffect(() => {
    const reset = () => setFitCount(null);
    window.addEventListener('resize', reset);
    return () => window.removeEventListener('resize', reset);
  }, []);
  // Measured after every render on purpose (rows can change height any time); it only ever lowers fitCount, so it settles.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const list = vehicleListRef.current;
    if (!list || !fit) return;
    let scroller: HTMLElement | null = list.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!scroller) return;
    const overflow = scroller.scrollHeight - scroller.clientHeight;
    const rows = list.querySelectorAll<HTMLElement>(':scope > button, :scope > div[role]');
    if (overflow <= 0 || rows.length === 0) return;
    const rowH = rows[0].getBoundingClientRect().height || 50;
    const current = fitCount ?? allListed.length;
    // Room for the "and N other vehicles" line too.
    const next = Math.max(1, current - Math.ceil((overflow + 28) / rowH));
    if (next < current) setFitCount(next);
  });
  const shownVehicles = fitCount != null && fitCount < allListed.length ? allListed.slice(0, fitCount) : allListed;
  const hiddenVehicles = allListed.length - shownVehicles.length;
  return { allListed, vehiclesOpen, setVehiclesOpen, vehicleListRef, shownVehicles, hiddenVehicles };
}
