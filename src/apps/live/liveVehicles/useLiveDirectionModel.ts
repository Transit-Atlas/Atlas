import { useMemo } from 'react';
import type { Agency } from '../../../App';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import type { MapFocus } from '../../../utils/routeFocus';
import { directionBranchFallback } from '../../../../shared/headsignDisplay';
import { liveCardDirections, liveCardModelNow, liveCardRowKeys } from '../../../../shared/liveScheduledHeadway';
import { focusDirectionKey, groupVehiclesByDirection, mergeIntoCardRows, type CardRowKey } from '../../../../shared/liveGrouping';
import { splitRouteKey } from '../../../../shared/routeKey';
import { liveRouteKeyNow } from './liveRouteKeyNow';
import type { RouteGroup, RouteLayerFn } from './types';

type Args = {
  selectedGroup: RouteGroup | null;
  selectedRoute: string | null;
  selectedDirection: string | null;
  cardVehicle: LiveVehicle | null;
  routeLayer: RouteLayerFn;
  agencies: Agency[];
  directionLabels: Map<number, string>;
};

/** The route's vehicles grouped by destination on the card's own rows, and the map focus that follows. */
export function useLiveDirectionModel({ selectedGroup, selectedRoute, selectedDirection, cardVehicle, routeLayer, agencies, directionLabels }: Args) {
  // The vehicles the list shows: every one on the route, as "Right now" shows every direction (CIV-2901 v3).
  const listVehicles = useMemo(() => selectedGroup?.vehicles ?? [], [selectedGroup]);

  // Group vehicles by destination; every listed vehicle lands in a group (see groupVehiclesByDirection).
  // The route card's own destination rows, by direction: every group of vehicles goes under one of them where it can
  // (mergeIntoCardRows), so no destination is listed twice (#1877).
  const { cardRows, drawnDirections } = useMemo((): { cardRows: CardRowKey[]; drawnDirections: Set<number> } => {
    if (!selectedGroup) return { cardRows: [], drawnDirections: new Set() };
    const slug = selectedGroup.agencySlug;
    const fc = routeLayer(slug);
    const key = liveRouteKeyNow(slug, fc, selectedGroup.routeShortName);
    // Only the rows the card draws now (the same model Studio draws). The whole day's shapes also name "Broadview Ave"
    // (505's short trips), a row the card doesn't draw, so a group by that name matched it and stayed a row of its own.
    const model = fc && key ? liveCardModelNow(fc, agencies, slug, selectedGroup.routeShortName) : null;
    return { cardRows: liveCardRowKeys(model, selectedGroup.routeShortName), drawnDirections: liveCardDirections(model) };
  }, [selectedGroup, routeLayer, agencies]);
  const vehiclesByDirection = useMemo(
    () => (selectedGroup ? mergeIntoCardRows(groupVehiclesByDirection(listVehicles, directionLabels), cardRows) : null),
    [selectedGroup, listVehicles, directionLabels, cardRows],
  );

  // Worth showing groups when there is more than one, or the one group has a real destination name.
  const canGroupByDirection = useMemo(() => {
    if (!vehiclesByDirection || vehiclesByDirection.size === 0) return false;
    if (vehiclesByDirection.size > 1) return true;
    // A sole group named only by the unnamed-direction fallback says nothing; a real name (even an agency's own
    // "Outbound") is worth showing.
    const [[soleKey, soleVehicles]] = [...vehiclesByDirection.entries()];
    if (cardRows.some(r => r.key === soleKey)) return true; // the card's own row carries them
    return !soleVehicles.some(v => v.directionId != null && soleKey === directionBranchFallback(v.directionId));
  }, [vehiclesByDirection, cardRows]);

  // Every vehicle stays on the map; a picked route keeps its own at full strength and fades the rest. A picked
  // direction, or the direction of the vehicle whose card is open, narrows that to the direction's vehicles.
  const focusDirection = focusDirectionKey(selectedDirection, cardVehicle, directionLabels);
  const focusIds = focusDirection ? (vehiclesByDirection?.get(focusDirection) ?? []).map(v => v.id).join(',') : null;
  const focus = useMemo<MapFocus | null>(() => {
    if (!selectedRoute) return null;
    const { agencySlug, routeId: routeShortName } = splitRouteKey(selectedRoute);
    return { agencySlug, routeShortName, ids: focusIds != null ? focusIds.split(',').filter(Boolean) : null };
  }, [selectedRoute, focusIds]);

  return { listVehicles, vehiclesByDirection, canGroupByDirection, focus, cardRows, drawnDirections };
}
