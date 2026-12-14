import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Agency } from '../../../App';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { useRouteAnalysis } from '../../../hooks/useRouteAnalysisPatterns';
import { useLiveTripDirections } from '../../../hooks/useLiveTripDirections';
import { useLiveLateness } from '../../../hooks/useLiveLateness';
import { resolveLiveVehicles } from '../../../utils/liveResolveVehicles';
import { streetJoin } from '../../../../shared/stopLabel';
import { buildRouteKey } from '../../../../shared/routeKey';
import { routeDirectionLabels } from '../../../../shared/liveGrouping';
import type { VehicleCardFrom } from './vehicleCardBack';
import type { RouteGroup, RouteLayerFn, SetState } from './types';
import { useCardNowSec } from './useLiveCardEffects';
import { useSelectedRouteInfo } from './useSelectedRouteInfo';

const NO_VEHICLES: LiveVehicle[] = [];

type Args = {
  routeGroups: RouteGroup[];
  selectedRoute: string | null;
  vehicleCard: { routeKey: string; id: string; from: VehicleCardFrom } | null;
  vehiclePick: string[] | null;
  vehiclesBySlug: Record<string, LiveVehicle[]>;
  allVehicles: LiveVehicle[];
  routeLayer: RouteLayerFn;
  routeFeature: Parameters<typeof useSelectedRouteInfo>[1];
  agencies: Agency[];
  tripDirections: ReadonlyMap<string, number> | null;
  setTripDirections: SetState<ReadonlyMap<string, number> | null>;
};

/** The picked route and its open vehicle card: the group, its vehicle, Follow, lateness, trip directions, names and analysis. */
export function useLiveSelectedRoute({ routeGroups, selectedRoute, vehicleCard, vehiclePick, vehiclesBySlug, allVehicles, routeLayer, routeFeature, agencies, tripDirections, setTripDirections }: Args) {
  // Data for route card view
  const selectedGroup = selectedRoute
    ? routeGroups.find(g => buildRouteKey(g.agencySlug, g.routeShortName) === selectedRoute) ?? null
    : null;
  const cardVehicle = vehicleCard && vehicleCard.routeKey === selectedRoute
    ? selectedGroup?.vehicles.find(v => v.id === vehicleCard.id) ?? null
    : null;
  const cardNowSec = useCardNowSec(cardVehicle != null);
  // CIV-5301: Follow is on for one vehicle; it ends when its card closes (no card, no follow) or the map is dragged.
  const [followId, setFollowId] = useState<string | null>(null);
  const followSlug = cardVehicle && followId === cardVehicle.id ? cardVehicle.agencySlug : null;
  const followVehicle = useMemo(() => (followSlug && followId ? { agencySlug: followSlug, id: followId } : null), [followSlug, followId]);
  const endFollow = useCallback(() => setFollowId(null), []);
  // CIV-2033: the card's Status and Left rows, measured like History at the last stop the vehicle left.
  const measuredLateness = useLiveLateness(cardVehicle?.agencySlug, selectedGroup?.routeShortName, cardVehicle?.id, cardVehicle?.tsEpoch);
  // The picked route's trip directions, kept on the route card and the vehicle card alike (a card opened from a link
  // has never shown the route card) (CIV-1068).
  // CIV-3173 part 2 (one model): the pairing reads the route's vehicles placed by shape alone, as Studio's panel does. Fed
  // the vehicles already resolved by this same answer, a wrong pairing could hold itself in place, so a car counted the
  // other way made the direction's live reading incomplete on the map while Studio read it at the same moment.
  const pairingSlug = selectedGroup?.agencySlug ?? null;
  const guessedSelected = useMemo(
    () => (pairingSlug ? resolveLiveVehicles((vehiclesBySlug[pairingSlug] ?? []).filter(v => buildRouteKey(pairingSlug, v.routeShortName) === selectedRoute), routeLayer(pairingSlug)) : NO_VEHICLES),
    [pairingSlug, vehiclesBySlug, routeLayer, selectedRoute],
  );
  const routeTrips = useLiveTripDirections(pairingSlug, selectedGroup?.routeShortName ?? null, guessedSelected);
  useEffect(() => { setTripDirections(routeTrips.byVehicle); }, [routeTrips.byVehicle, setTripDirections]);
  // The card's Direction and Ends at rows wait until the vehicles have been placed by their trips (and, below, until the
  // route's analysis has said short turn or branch), so it never shows the nearest-shape guess first.
  const cardDirectionsReady = routeTrips.settled && tripDirections === routeTrips.byVehicle;
  const selectedAgencyName = selectedGroup
    // The full feed name, not agencyDisplayName: RouteCardTitle's routeLabels keys agency-specific name rules on it.
    ? (agencies.find(a => a.slug === selectedGroup.agencySlug)?.name ?? selectedGroup.agencySlug)
    : null;

  const { selectedRouteLongName, selectedRouteType, selectedRouteModeLabel, modeWordFor, vehicleNounFor, selectedRouteModeWord } = useSelectedRouteInfo(selectedGroup, routeFeature);

  // Overlapping dots: the vehicles under the click that are still in the feed.
  const pickVehicles = useMemo(() => {
    if (!vehiclePick) return [];
    const byId = new Map(allVehicles.map(v => [v.id, v]));
    return vehiclePick.map(id => byId.get(id)).filter((v): v is LiveVehicle => !!v);
  }, [vehiclePick, allVehicles]);

  // Short turn or branch, from the route's Live analysis, read only while a vehicle card is open (CIV-1043).
  const { value: cardAnalysis, settled: cardAnalysisSettled } = useRouteAnalysis(selectedGroup?.agencySlug ?? null, selectedGroup?.routeShortName ?? null, !!cardVehicle);

  // Direction label lookup from GeoJSON features: the route's main destination per direction, i.e. the
  // headsign of its longest shape (a short turn like Roncesvalles must not rename the Humber direction).
  const directionLabels = useMemo(() => {
    if (!selectedGroup) return new Map<number, string>();
    const fc = routeLayer(selectedGroup.agencySlug);
    return fc ? new Map([...routeDirectionLabels(fc.features, selectedGroup.routeShortName)].map(([d, l]) => [d, streetJoin(l)])) : new Map<number, string>();
  }, [selectedGroup, routeLayer]);

  return {
    selectedGroup, cardVehicle, cardNowSec, setFollowId, followVehicle, endFollow, measuredLateness, cardDirectionsReady, selectedAgencyName,
    selectedRouteLongName, selectedRouteType, selectedRouteModeLabel, modeWordFor, vehicleNounFor, selectedRouteModeWord,
    pickVehicles, cardAnalysis, cardAnalysisSettled, directionLabels,
  };
}
