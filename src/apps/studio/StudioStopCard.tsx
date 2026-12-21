import { useMemo, useState } from 'react';
import { StopCard } from '../../components/Interval/panels/StopCard';
import { stopCardDataProps, useStopCardData } from '../../components/Interval/sidebar/useStopCardData';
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
export function StudioStopCard({ slug, stopId, geo, mapLayers, agencies, day, period, recorded, recordedPeriod, back, onRoutePick }: {
  slug: string;
  stopId: string;
  geo: GeoJSON.FeatureCollection | undefined;
  /** The map's loaded layers: the nearby routes read every agency near the stop (CIV-6048), this agency's own file standing in for its entry. */
  mapLayers?: Record<string, GeoJSON.FeatureCollection>;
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
  const layers = useMemo(() => ({ ...mapLayers, ...(geo ? { [slug]: geo } : {}) }), [mapLayers, geo, slug]);
  const data = useStopCardData({
    nonCorridorLayers: layers, selectedStop: `${slug}::${stopId}`, currentDay: day, period, agencies, stopAgencyFilter,
  });
  const { currentStop } = data;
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
      stopAgencyFilter={stopAgencyFilter}
      setStopAgencyFilter={setStopAgencyFilter}
      period={period}
      day={day}
      {...stopCardDataProps(data)}
      extra={extra}
    />
  );
}
