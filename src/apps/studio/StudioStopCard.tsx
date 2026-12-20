import { useState } from 'react';
import { StopCard, type NearbyConnection, type StopRoute } from '../../components/Interval/panels/StopCard';
import { useStopCardData } from '../../components/Interval/sidebar/useStopCardData';
import { SidebarCardSection } from '../../components/Interval/cardUi/sidebarLayout';
import { LIVE_CARD_TEXT } from '../../../shared/liveWording';
import { splitRouteKey } from '../../../shared/routeKey';
import type { Agency } from '../../App';
import type { DayType, TimePeriod } from '../../hooks/useIntervalStats';
import type { CardGroup } from '../live/components/stopCardModel';

/**
 * CIV-6285 (CIV-6048 pick 1, Ryan: "1 and next"): a stop picked in Studio's Live (on the map, or on a vehicle's card) opens
 * the main map's own stop card (StopCard, from the same data hook) in Studio's panel, its routes and how often they run,
 * with the stop's recorded figures as a section under it. A route row opens that route on the page.
 */
export function StudioStopCard({ slug, stopId, geo, agencies, day, period, recorded, recordedPeriod, back, onRoutePick }: {
  slug: string;
  stopId: string;
  geo: GeoJSON.FeatureCollection | undefined;
  agencies: Agency[];
  day: DayType;
  period: TimePeriod;
  /** The stop's recorded figures, in the groups the map's small card showed; null where the stop has none. */
  recorded: readonly CardGroup[] | null;
  /** The recorded part's time of day ("Midday"); none for the whole day. */
  recordedPeriod?: string;
  back: { to: string; onClick: () => void };
  /** A route row's route, by the number riders know. */
  onRoutePick: (routeShortName: string) => void;
}) {
  const [stopAgencyFilter, setStopAgencyFilter] = useState<string | null>(null);
  const layers = geo ? { [slug]: geo } : {};
  const { currentStop, stopRoutes, stopAgencies, filteredStopRoutes, nearbyConnections } = useStopCardData({
    nonCorridorLayers: layers, selectedStop: `${slug}::${stopId}`, currentDay: day, period, agencies, stopAgencyFilter,
  });
  if (!currentStop) return null;
  const openRoute = (rKey: string | null) => {
    if (!rKey) return;
    const { routeId } = splitRouteKey(rKey);
    const f = geo?.features.find(x => x.geometry.type !== 'Point' && String(x.properties?.routeId) === routeId);
    onRoutePick(String(f?.properties?.routeShortName ?? routeId));
  };
  const extra = recorded?.length ? recorded.map((g, i) => (
    <SidebarCardSection key={g.heading ?? i} label={g.heading ?? undefined} end={i === 0 ? LIVE_CARD_TEXT.recorded(recordedPeriod) : undefined}>
      {g.lines.map(l => <div key={l} className="text-sm text-[var(--text-secondary)]">{l}</div>)}
    </SidebarCardSection>
  )) : null;
  return (
    <StopCard
      currentStop={currentStop}
      back={back}
      setSelectedStop={s => { if (s == null) back.onClick(); }}
      setSelectedRoute={openRoute}
      stopAgencies={stopAgencies}
      stopAgencyFilter={stopAgencyFilter}
      setStopAgencyFilter={setStopAgencyFilter}
      filteredStopRoutes={filteredStopRoutes as StopRoute[]}
      stopRoutes={stopRoutes as StopRoute[]}
      period={period}
      day={day}
      nearbyConnections={nearbyConnections as NearbyConnection[]}
      liveStop={currentStop.agencySlug && currentStop.stopId
        ? { slug: currentStop.agencySlug as string, stopId: currentStop.stopId as string, lat: currentStop.lat as number, lon: currentStop.lon as number }
        : null}
      extra={extra}
    />
  );
}
