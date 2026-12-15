import { useCallback, useMemo } from 'react';
import { effectiveMode, knownModeLabel, type EffectiveModeInput } from '../../../../shared/modes';
import { GENERIC_VEHICLE, vehicleModeWord } from '../../../../shared/format';
import { routeFeatureForShortName } from '../../../../shared/routeKey';
import type { RouteId } from './types';

type RouteFeatureFn = (slug: string, routeShortName: string) => ReturnType<typeof routeFeatureForShortName>;

export function useSelectedRouteInfo(selectedGroup: RouteId | null, routeFeature: RouteFeatureFn) {
  // The selected route's long name and the feed's route_type (so the title reads the same as the regular route card's).
  const selectedRouteProps = useMemo(() => {
    const feature = selectedGroup ? routeFeature(selectedGroup.agencySlug, selectedGroup.routeShortName) : undefined;
    return (feature?.properties ?? null) as { routeLongName?: string | null; routeType?: number | null } | null;
  }, [selectedGroup, routeFeature]);
  const selectedRouteLongName = selectedRouteProps?.routeLongName ?? null;
  const selectedRouteType = selectedRouteProps?.routeType ?? null;
  // CIV-2024: the vehicle card's heading, the route's mode as the map reads it (CIV-1812), e.g. "Streetcar".
  const selectedRouteModeLabel = selectedRouteProps?.routeType == null || !selectedGroup ? null
    : knownModeLabel(effectiveMode({ ...(selectedRouteProps as EffectiveModeInput), agencySlug: selectedGroup.agencySlug }));

  // Vehicle word for the selected route's mode ("Streetcar 4508", not "Bus 4508")
  const modeWordFor = useCallback(
    (agencySlug: string, routeShortName: string) => {
      // The route's mode as the map reads it (CIV-1812): an LRT line or a monorail is a train, even when its feed type is tram.
      const props = routeFeature(agencySlug, routeShortName)?.properties as EffectiveModeInput | null | undefined;
      return vehicleModeWord(props?.routeType == null ? null : effectiveMode({ ...props, agencySlug }));
    },
    [routeFeature],
  );
  /**
   * CIV-2044: the noun a vehicle row leads with, "Streetcar 4632": the vehicle word, or the mode's own name where the
   * vehicle word alone would be "Vehicle" (a streetcar shows its bare number elsewhere, CIV-926).
   */
  const vehicleNounFor = useCallback(
    (agencySlug: string, routeShortName: string) => {
      const word = modeWordFor(agencySlug, routeShortName);
      if (word !== GENERIC_VEHICLE) return word;
      const props = routeFeature(agencySlug, routeShortName)?.properties as EffectiveModeInput | null | undefined;
      return (props?.routeType == null ? null : knownModeLabel(effectiveMode({ ...props, agencySlug }))) ?? word;
    },
    [modeWordFor, routeFeature],
  );
  const selectedRouteModeWord = useMemo(
    () => (selectedGroup ? modeWordFor(selectedGroup.agencySlug, selectedGroup.routeShortName) : 'Bus'),
    [selectedGroup, modeWordFor],
  );
  return { selectedRouteLongName, selectedRouteType, selectedRouteModeLabel, modeWordFor, vehicleNounFor, selectedRouteModeWord };
}
