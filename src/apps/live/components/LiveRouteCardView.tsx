import type { ComponentProps, ReactNode } from 'react';
import { RouteCardHeadway } from '../../../components/Interval/panels/RouteCardHeadway';
import { NO_HEADWAY_LIMIT } from '../../../../shared/rules/limits';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import type { useLiveRouteCard } from '../liveVehicles/useLiveRouteCard';
import LiveStaleNote from './LiveStaleNote';
import LiveTripsTodayChart from './LiveTripsTodayChart';
import { useLiveTripsToday } from '../../../hooks/useLiveTripsToday';
import { LIVE_CARD_TEXT } from '../../../../shared/liveWording';
import { vehicleModePlural } from '../../../../shared/format';

type CardProps = ComponentProps<typeof RouteCardHeadway>;
type LiveRouteCard = ReturnType<typeof useLiveRouteCard>;

/**
 * CIV-5297 (Ryan, 2026-12-12, on main Live's Burlington 1 card: "like should the live card ui in studio look more like
 * this"): THE Live route card, the map's own route card (RouteCardHeadway) for the route now, with each destination's live
 * vehicles and gaps on its row. Main Live and Studio's Live pages both draw this one component; only what the card's
 * links do and what sits in its section slot differ.
 */
export default function LiveRouteCardView({ live, slug, vehicles, back, onClose, onInfoOpen, extra, rowLive, sharedLive, directionExtra, routeShortName, modeWord }: {
  live: LiveRouteCard & { routeCard: NonNullable<LiveRouteCard['routeCard']> };
  slug: string;
  /** The route as Live names it, for its trips made today. */
  routeShortName: string;
  /** The route's vehicle word ("Bus"), for the heading over its live rows. */
  modeWord: string;
  /** The route's vehicles: the grey "Locations last updated" line shows while none of them has reported recently. */
  vehicles: ReadonlyArray<Pick<LiveVehicle, 'tsEpoch'>>;
  back: NonNullable<CardProps['back']>;
  /** Going back from a variant link (a map route key Live can't open) closes the card. */
  onClose: () => void;
  onInfoOpen?: CardProps['onInfoOpen'];
  extra?: CardProps['extra'];
  rowLive?: CardProps['rowLive'];
  sharedLive?: CardProps['sharedLive'];
  directionExtra?: CardProps['directionExtra'];
}): ReactNode {
  const { routeCard, cardPeriod, setCardPeriod, hoveredBranch, setHoveredBranch } = live;
  const day = useLiveTripsToday(slug, routeShortName);
  return (
    <RouteCardHeadway
      currentRoute={routeCard.currentRoute}
      agencyFeatures={routeCard.fc.features}
      variantFamily={routeCard.variantFamily}
      routeSlug={routeCard.slug}
      routeAgency={routeCard.agency}
      setSelectedAgencySlug={undefined}
      setSelectedRoute={r => { if (r == null) onClose(); }}
      back={back}
      // Live has no frequency filter, so every row shows as it is and no filter notice applies.
      maxHeadway={NO_HEADWAY_LIMIT}
      period={cardPeriod}
      setPeriod={setCardPeriod}
      directionGroups={routeCard.directionGroups}
      hideSpan={false}
      routeIsStale={routeCard.routeIsStale}
      selectedRouteOutOfFilter={false}
      hideFilterNotices
      expDateStr={routeCard.expDateStr}
      hoveredBranch={hoveredBranch}
      setHoveredBranch={setHoveredBranch}
      onInfoOpen={onInfoOpen}
      extra={extra}
      rowLive={rowLive}
      // CIV-5473: a Live card's chart is the trips made today; the schedule's chart is never drawn here, with or without them.
      chart={<LiveTripsTodayChart day={day} />}
      rowsHeading={{ label: LIVE_CARD_TEXT.onRoute(vehicleModePlural(modeWord)), end: LIVE_CARD_TEXT.now }}
      titleNote={<LiveStaleNote slug={slug} vehicles={vehicles} />}
      sharedLive={sharedLive}
      directionExtra={directionExtra}
    />
  );
}
