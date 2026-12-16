import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { useLiveLateness } from '../../../hooks/useLiveLateness';
import { useRouteAnalysis } from '../../../hooks/useRouteAnalysisPatterns';
import { useCardNowSec } from './useLiveCardEffects';
import type { RouteId } from './types';

/** What an open vehicle card reads beyond the vehicle itself, the same on main Live and Studio's Live (CIV-5994). Idle with no card open. */
export function useVehicleCardReadings(route: RouteId | null, cardVehicle: LiveVehicle | null) {
  const cardNowSec = useCardNowSec(cardVehicle != null);
  // CIV-2033: the card's Status and Left rows, measured like History at the last stop the vehicle left.
  const measuredLateness = useLiveLateness(cardVehicle?.agencySlug, route?.routeShortName, cardVehicle?.id, cardVehicle?.tsEpoch);
  // Short turn or branch, from the route's Live analysis, read only while a vehicle card is open (CIV-1043).
  const { value: cardAnalysis, settled: cardAnalysisSettled } = useRouteAnalysis(route?.agencySlug ?? null, route?.routeShortName ?? null, !!cardVehicle);
  return { cardNowSec, measuredLateness, cardAnalysis, cardAnalysisSettled };
}
