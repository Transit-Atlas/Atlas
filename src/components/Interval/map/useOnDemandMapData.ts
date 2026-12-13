import { useMemo } from 'react';
import type { Agency } from '../../../App';
import type { TimePeriod } from '../../../hooks/useIntervalStats';
import type { DayType } from '../../../../shared/dayTypes';
import { useReportOnDemandVisible } from '../../../hooks/useOnDemandData';
import { resolveOnDemandLinkTarget } from '../../../utils/onDemandSelection';
import { isOnDemandStopFocused, isOnDemandZoneFocused, ON_DEMAND_FOCUSED_PROP, type OnDemandFocusTarget } from './onDemandFocus';
import { isFridayServiceDayIn, isOnDemandStopShown, isOnDemandZoneShown, localDateIn, onDemandHoursConfirmed, onDemandStopZoneNames } from '../../../../shared/onDemandAvailability';

function featureAreaName(feature: GeoJSON.Feature): string | undefined {
  return (feature.properties as { areaName?: string } | undefined)?.areaName;
}

/**
 * The on-demand zones and stops the map draws, and the focused service. Each zone and stop is filtered on its own
 * hours (zones/stops that aren't running are hidden, like fixed routes); ones with no hours on file stay visible but
 * are drawn muted so they never read as confirmed service.
 */
export function useOnDemandMapData({
  agencies, selectedAgencies, onDemandShown, selectedOnDemandSlug, selectedOnDemandZoneId, day, period, periodFollowsNow = false,
}: {
  agencies: Agency[];
  selectedAgencies?: Set<string>;
  onDemandShown: boolean;
  selectedOnDemandSlug: string | null;
  selectedOnDemandZoneId: string | null;
  day: DayType;
  period: TimePeriod;
  /** CIV-4798: Time is on Now, so a Friday reads each zone's Friday hours. */
  periodFollowsNow?: boolean;
}) {
  useReportOnDemandVisible(onDemandShown);
  const onDemandAgencies = useMemo(() => (
    onDemandShown
      ? agencies.filter(agency => agency.onDemandServiceArea && (selectedAgencies?.has(agency.slug) ?? true))
      : []
  ), [agencies, selectedAgencies, onDemandShown]);
  const onDemandFocus = useMemo<OnDemandFocusTarget | null>(() => {
    if (!selectedOnDemandSlug) return null;
    // A link naming a separately run service (Trans-Cab) keeps all of that service's zones in focus (#1440).
    const service = agencies.find(agency => agency.slug === selectedOnDemandSlug)?.onDemandServiceArea;
    const target = resolveOnDemandLinkTarget(service, selectedOnDemandZoneId);
    if (target.kind === 'named-service') return { slug: selectedOnDemandSlug, zoneId: null, zoneIds: target.zoneIds };
    return { slug: selectedOnDemandSlug, zoneId: target.kind === 'zone' ? target.zoneId : selectedOnDemandZoneId ?? null };
  }, [selectedOnDemandSlug, selectedOnDemandZoneId, agencies]);
  const onDemandServiceAreaData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>>(() => ({
    type: 'FeatureCollection',
    features: onDemandAgencies.flatMap(agency => {
      const service = agency.onDemandServiceArea!;
      const today = localDateIn(agency.timezone);
      const friday = periodFollowsNow && day === 'Weekday' && isFridayServiceDayIn(agency.timezone);
      return service.features
        .filter(feature => isOnDemandZoneShown(service, featureAreaName(feature), day, period, today, friday))
        .map(feature => {
          const areaName = featureAreaName(feature);
          return {
            ...feature,
            properties: {
              ...(feature.properties ?? {}),
              agencySlug: agency.slug,
              agencyName: agency.name,
              onDemandZoneId: areaName ?? feature.id,
              hoursConfirmed: onDemandHoursConfirmed(service, areaName ? [areaName] : [], day, friday),
              ...(onDemandFocus ? { [ON_DEMAND_FOCUSED_PROP]: isOnDemandZoneFocused(onDemandFocus, agency.slug, areaName ?? feature.id) } : {}),
            },
          };
        });
    }),
  }), [day, onDemandAgencies, onDemandFocus, period, periodFollowsNow]);
  const onDemandStopData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => ({
    type: 'FeatureCollection',
    features: onDemandAgencies.flatMap(agency => {
      const service = agency.onDemandServiceArea!;
      const today = localDateIn(agency.timezone);
      const friday = periodFollowsNow && day === 'Weekday' && isFridayServiceDayIn(agency.timezone);
      return (service.stopFeatures ?? [])
        .filter(feature => isOnDemandStopShown(service, feature.properties, day, period, today, friday))
        .map(feature => {
          const zones = onDemandStopZoneNames(service, feature.properties);
          return {
            ...feature,
            properties: {
              ...(feature.properties ?? {}),
              agencySlug: agency.slug,
              agencyName: agency.name,
              // A stop inside exactly one zone opens that zone's card when clicked.
              ...(zones.length === 1 ? { onDemandZoneId: zones[0] } : {}),
              hoursConfirmed: onDemandHoursConfirmed(service, zones, day, friday),
              ...(onDemandFocus ? { [ON_DEMAND_FOCUSED_PROP]: isOnDemandStopFocused(onDemandFocus, agency.slug, zones) } : {}),
            },
          };
        });
    }),
  }), [day, onDemandAgencies, onDemandFocus, period, periodFollowsNow]);
  return { onDemandFocus, onDemandServiceAreaData, onDemandStopData };
}
