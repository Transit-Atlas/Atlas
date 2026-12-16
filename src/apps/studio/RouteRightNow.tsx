import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LiveRowLine } from '../../utils/liveFrequencyColours';
import LiveRouteCardView from '../live/components/LiveRouteCardView';
import { useLiveRouteCard } from '../live/liveVehicles/useLiveRouteCard';
import { LiveVehicleCard } from '../live/liveVehicles/LiveVehicleCard';
import { LiveVehicleList } from '../live/liveVehicles/LiveVehicleList';
import { useSelectedRouteInfo } from '../live/liveVehicles/useSelectedRouteInfo';
import { liveRouteDisplayName } from '../live/liveVehicles/useLiveRouteGroups';
import { useVehicleCardReadings } from '../live/liveVehicles/useVehicleCardReadings';
import { useVehicleListFit } from '../live/liveVehicles/useVehicleListFit';
import { vehicleCardBack } from '../live/liveVehicles/vehicleCardBack';
import RouteCardTitle from '../../components/RouteCardTitle';
import { useColorMode } from '../../hooks/useColorMode';
import { useStudioInfo } from './studioInfo';
import type { StudioBuses } from './useStudioLiveVehicles';
import LiveRoutePerformance from '../live/components/LiveRoutePerformance';
import { RouteCardRows } from '../../components/Interval/panels/RouteCardHeadway';
import { CardDirectionRow, CardHelpNotice, SidebarCardList, type CardReportButtonHandle } from '../../components/Interval/cardUi';
import { useAgencies } from '../../hooks/useAgencies';
import { useLiveFeeds } from '../../hooks/useLiveFeeds';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { useLiveTripDirections } from '../../hooks/useLiveTripDirections';
import { resolveLiveVehicles } from '../../utils/liveResolveVehicles';
import { LIVE_SHARED_GAP_KEY, STUDIO_ROUTE_PANEL_PENDING, type LiveRowGap } from '../../../shared/liveWording';
import { sameLiveRowGap } from '../../utils/liveRowValue';
import { liveCardModelNow, liveCardRowKeys, liveNotRunningNow, liveScheduledRowsNow } from '../../../shared/liveScheduledHeadway';
import { focusDirectionKey, groupVehiclesByDirection, rowlessGroupShown, mergeIntoCardRows, routeDirectionLabels, rowDirectionKey } from '../../../shared/liveGrouping';
import { streetJoin } from '../../../shared/stopLabel';
import { formatBranchLabel } from '../../../shared/format';
import { liveRouteEmptyNotice } from '../../../shared/noticeCopy';
import { agencyNameBySlug } from '../../../shared/agencyName';
import { routeFeatureForShortName } from '../../../shared/routeKey';
import { directionSummary } from '../live/LiveVehicles';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';

/**
 * CIV-2021, CIV-3047 (Ryan, 2026-11-27: "Then this should use a similar/same design for that part", "Using the same code
 * perhaps"): Studio's Live route panel draws the main map card's own row list (RouteCardRows) for the route now, every
 * direction, each destination once with its live vehicles and gaps, as main Live's card does. Live's "Right now" reading
 * runs behind it only to hand each destination its gaps. Studio's week figures stay below it.
 *
 * CIV-5994 (Ryan: "INSIDE SRTUDIO LIVE I CANT SEE INDIVUDAL BUSES but in norma llive i can"): a destination's row opens its vehicles
 * right under it and a vehicle opens its own card, both main Live's components (LiveVehicleList, LiveVehicleCard).
 */
export default function RouteRightNow({ buses, slug, routeShortName, card, onRowLines }: { /** The page's open vehicle, and what opens one (required, so no page can leave it out). */ buses: StudioBuses; slug: string; routeShortName: string; /** Not used: every direction shows, as on the map's card (#1921). */ direction?: number | null
  /** CIV-5476: each direction's rows with their live gaps and shapes, for the map's Frequency view (stable). */
  onRowLines?: (directionId: number, rows: readonly LiveRowLine[]) => void;
  /**
   * CIV-5297: a route's own panel passes its back link (and anything it adds under the card) to draw THE Live route card
   * (LiveRouteCardView, main Live's card) in place of its own header; left out (the agency's list of running routes), only
   * the rows show.
   */
  card?: { back: { to: string; onClick: () => void }; extra?: ReactNode; /** The panel's own header, shown only while the route card can't be built. */ header: ReactNode };
}) {
  const { agencies } = useAgencies();
  const { vehiclesBySlug, degradedBySlug, errorBySlug } = useLiveFeeds(true, [slug], slug);
  const polled = useMemo(() => (vehiclesBySlug[slug] ?? []).filter(v => v.routeShortName === routeShortName), [vehiclesBySlug, slug, routeShortName]);
  const geo = useAgencyGeo(slug);
  // CIV-3159 (same route, different gaps on the map and here): the vehicles read as the map's card reads them, one
  // resolver for both (resolveLiveVehicles), with the trips' own directions winning over the shape guess.
  const guessed = useMemo(() => resolveLiveVehicles(polled, geo), [polled, geo]);
  const trips = useLiveTripDirections(slug, routeShortName, guessed, true);
  const vehicles = useMemo(() => resolveLiveVehicles(polled, geo, trips.byVehicle), [polled, geo, trips.byVehicle]);
  const onInfoOpen = useStudioInfo();
  const reportRef = useRef<CardReportButtonHandle>(null);
  const model = useMemo(() => liveCardModelNow(geo, agencies, slug, routeShortName), [geo, agencies, slug, routeShortName]);
  const routeId = useMemo(() => ({ agencySlug: slug, routeShortName }), [slug, routeShortName]);
  const routeFeature = useCallback((_slug: string, name: string) => (geo ? routeFeatureForShortName(geo.features, name) : undefined), [geo]);
  const { selectedRouteLongName, selectedRouteType, selectedRouteModeLabel, selectedRouteModeWord: modeWord } = useSelectedRouteInfo(routeId, routeFeature);
  const routeLongName = selectedRouteLongName ?? '';
  // The same grouping as main Live: by destination, then under the card's own rows (mergeIntoCardRows, #1877).
  const rowKeys = useMemo(() => liveCardRowKeys(model, routeShortName), [model, routeShortName]);
  const directionLabels = useMemo(() => (geo ? new Map([...routeDirectionLabels(geo.features, routeShortName)].map(([d, l]) => [d, streetJoin(l)])) : new Map<number, string>()), [geo, routeShortName]);
  const groups = useMemo(() => mergeIntoCardRows(groupVehiclesByDirection(vehicles, directionLabels), rowKeys), [directionLabels, rowKeys, vehicles]);
  // The open destination, its vehicles listed under its row; a new route closes it, a vehicle's card keeps it for the way back.
  const routeKey = `${slug}::${routeShortName}`;
  // The route's own panel shares it with the page, which keeps it in the link (CIV-6002); a row in the agency's list keeps its own.
  const [ownRow, setOwnRow] = useState<string | null>(null);
  useEffect(() => { setOwnRow(null); }, [routeKey]);
  const [openRow, setOpenRow] = card ? [buses.openRow, buses.setOpenRow] : [ownRow, setOwnRow];
  // A destination with no vehicle on this route has no row to close it by (a link edited to another route): it closes itself.
  const rowGone = openRow != null && !!geo && trips.settled && groups.size > 0 && !groups.has(openRow);
  useEffect(() => { if (rowGone) setOpenRow(null); }, [rowGone, setOpenRow]);
  const toggleRow = (key: string) => setOpenRow(openRow === key ? null : key);
  const routeLayer = useCallback((s: string) => (s === slug ? geo ?? undefined : undefined), [slug, geo]);
  const { allListed, vehicleListRef, shownVehicles, hiddenVehicles } = useVehicleListFit({ destination: openRow, vehiclesByDirection: groups, listVehicles: vehicles, selectedGroup: routeId, routeLayer, selectedRoute: routeKey, selectedDirection: openRow, fit: false });
  const colorMode = useColorMode();
  const vehicleList = <LiveVehicleList listRef={vehicleListRef} shownVehicles={shownVehicles} hiddenVehicles={hiddenVehicles} colorMode={colorMode} selectedRouteModeWord={modeWord} onVehicleClick={buses.openVehicle} />;
  // The open vehicle, on this route's own panel only.
  const cardVehicle = card && buses.card ? vehicles.find(v => v.id === buses.card!.id) ?? null : null;
  const readings = useVehicleCardReadings(routeId, cardVehicle);
  // The open destination's vehicles, or the open vehicle's direction's, stay at full strength on the map, as on main Live.
  const focusKey = card ? focusDirectionKey(openRow, cardVehicle, directionLabels) : null;
  const focusIds = focusKey ? (groups.get(focusKey) ?? []).map(v => v.id).join(',') : null;
  const { setFocusIds } = buses;
  const ownsFocus = !!card;
  useEffect(() => { if (ownsFocus) setFocusIds(focusIds); }, [ownsFocus, focusIds, setFocusIds]);
  useEffect(() => (ownsFocus ? () => setFocusIds(null) : undefined), [ownsFocus, setFocusIds]);
  // Each destination's live gaps, handed up by Live's own reading (onDestinationGaps), as on main Live's card.
  const [gaps, setGaps] = useState<ReadonlyMap<number, ReadonlyMap<string, LiveRowGap>>>(new Map());
  const onDestinationGaps = useCallback((directionId: number, g: ReadonlyMap<string, LiveRowGap>) => {
    setGaps(prev => {
      const old = prev.get(directionId);
      if (old && old.size === g.size && [...g].every(([k, t]) => sameLiveRowGap(old.get(k), t))) return prev;
      return new Map(prev).set(directionId, g);
    });
  }, []);
  const scheduledRowsFor = useCallback(
    (directionId: number, label: string) => liveScheduledRowsNow(geo, agencies, slug, routeShortName, { directionId, label }),
    [geo, agencies, slug, routeShortName],
  );
  // CIV-5765: the card's no-trips line, as main Live's card reads it.
  const noTripsAt = useCallback((ms: number) => liveNotRunningNow(geo ?? undefined, slug, routeShortName, new Date(ms)), [geo, slug, routeShortName]);
  const rowLive = (feature: ShapeProperties) => {
    const key = rowDirectionKey(feature.headsign, routeShortName);
    const vs = key ? groups.get(key) : undefined;
    if (!key || !vs?.length) return null;
    const gap = [...gaps.values()].map(g => g.get(key)).find(t => t != null);
    return { key, subLabel: directionSummary(vs, modeWord), gap, onClick: () => toggleRow(key), below: openRow === key ? vehicleList : undefined };
  };
  const feedDown = !!degradedBySlug[slug] || !!errorBySlug[slug];
  // CIV-6048 (#1750): once the feed has answered, a route with no vehicle out says so in main Live's words; "No live reading" only
  // while there is no answer, or with vehicles out whose gaps can't be read.
  const emptyNote = vehicles.length === 0 && (vehiclesBySlug[slug] || errorBySlug[slug])
    ? liveRouteEmptyNotice(agencyNameBySlug(agencies, slug), routeShortName, true, [], errorBySlug[slug] != null)
    : STUDIO_ROUTE_PANEL_PENDING.noReading;
  // CIV-5297: the route's card as main Live builds it (useLiveRouteCard), from this agency's route layer.
  const wantsCard = !!card;
  const group = wantsCard ? routeId : null;
  const live = useLiveRouteCard(group, group ? `${slug}::${routeShortName}` : null, routeLayer, agencies);
  const reading = (
    <LiveRoutePerformance
      key={`${slug}::${routeShortName}`}
      slug={slug}
      routeShortName={routeShortName}
      vehicles={vehicles}
      feedDegraded={feedDown}
      scheduledRowsFor={scheduledRowsFor}
      noTripsAt={noTripsAt}
      // With the card's rows to carry them, the reading only hands up each destination's gaps; while the route's shapes
      // load, it draws its own rows.
      onDestinationGaps={model || (card && live.routeCard) ? onDestinationGaps : undefined}
      onRowLines={onRowLines}
      rowVehicles={groups}
      unavailableMessage={emptyNote}
      liveEnabled
    />
  );
  const unclaimed = <Unclaimed groups={groups} rowKeys={new Set(rowKeys.map(r => r.key))} modeWord={modeWord} routeShortName={routeShortName} routeLongName={routeLongName} openRow={openRow} onToggle={toggleRow} vehicleList={vehicleList} />;
  if (card && cardVehicle) {
    const agency = agencies.find(a => a.slug === slug);
    const back = vehicleCardBack(buses.card?.from ?? 'route', liveRouteDisplayName(routeShortName, selectedRouteLongName, cardVehicle.displayName), card.back.to);
    return (
      <LiveVehicleCard
        selectedGroup={routeId}
        cardVehicle={cardVehicle}
        following={buses.following}
        onFollow={buses.toggleFollow}
        routeCardTitle={<RouteCardTitle routeShortName={routeShortName} routeLongName={selectedRouteLongName} routeType={selectedRouteType} agencySlug={slug} agencyName={agency?.name ?? slug} showAgency={false} />}
        reportAgencyName={agency ? agencyNameBySlug(agencies, slug) : null}
        hasAgencies={agency != null}
        selectedAgencyName={agency?.name ?? slug}
        allListed={allListed}
        selectedRouteModeWord={modeWord}
        selectedRouteModeLabel={selectedRouteModeLabel}
        cardDirectionLabel={cardVehicle.directionId != null ? directionLabels.get(cardVehicle.directionId) : undefined}
        {...readings}
        cardDirectionsReady={trips.settled}
        colorMode={colorMode}
        backTo={back.label}
        onStopClick={buses.onStopClick}
        mapStops={geo}
        analysisStopsOnly
        onBack={back.keepRoute ? buses.closeVehicle : card.back.onClick}
      />
    );
  }
  if (card && live.routeCard) {
    return (
      <LiveRouteCardView
        live={{ ...live, routeCard: live.routeCard }}
        slug={slug}
        routeShortName={routeShortName}
        modeWord={modeWord}
        vehicles={vehicles}
        back={card.back}
        onClose={card.back.onClick}
        onInfoOpen={onInfoOpen}
        extra={<>{reading}{unclaimed}{card.extra}</>}
        rowLive={rowLive}
        sharedLive={dirId => gaps.get(dirId)?.get(LIVE_SHARED_GAP_KEY)}
      />
    );
  }
  if (!model) return <>{card?.header}{reading}{card?.extra}</>;
  if (vehicles.length === 0) return <>{card?.header}<CardHelpNotice message={emptyNote} />{card?.extra}</>;
  return (
    <>
      {card?.header}
      {reading}
      {/* The map card's own list spacing around its direction headings. */}
      <SidebarCardList><RouteCardRows model={model} reportRef={reportRef} rowLive={rowLive} sharedLive={dirId => gaps.get(dirId)?.get(LIVE_SHARED_GAP_KEY)} /></SidebarCardList>
      {unclaimed}
      {card?.extra}
    </>
  );
}

/**
 * CIV-3169 (#1937): the destinations none of the card's rows carries (overnight, before the card has rows for the hour), one
 * row each named by its destination, as main Live's card lists them (LiveVehicles' directionExtra). Vehicles with no
 * destination make no row: there is no placeholder ("No destination") row.
 */
export function unclaimedGroups(groups: ReadonlyMap<string, LiveVehicle[]>, rowKeys: ReadonlySet<string>): [string, LiveVehicle[]][] {
  return [...groups].filter(([k, vs]) => vs.length > 0 && rowlessGroupShown(k) && !rowKeys.has(k));
}

function Unclaimed({ groups, rowKeys, modeWord, routeShortName, routeLongName, openRow, onToggle, vehicleList }: { openRow: string | null; onToggle: (key: string) => void; vehicleList: ReactNode; groups: ReadonlyMap<string, LiveVehicle[]>; rowKeys: ReadonlySet<string>; modeWord: string; routeShortName: string; routeLongName: string }) {
  return <>{unclaimedGroups(groups, rowKeys).map(([key, vs]) => (
    <Fragment key={`live:${key}`}>
      <CardDirectionRow labelWeight="regular" label={formatBranchLabel(key, routeShortName, routeLongName)} labelEnd={directionSummary(vs, modeWord)} onClick={() => onToggle(key)} chevron />
      {openRow === key && vehicleList}
    </Fragment>
  ))}</>;
}
