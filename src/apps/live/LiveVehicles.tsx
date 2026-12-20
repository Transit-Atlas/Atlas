import React, { useEffect, useMemo, useState } from 'react';
import { LIVE_SHARED_GAP_KEY, type LiveRowGap } from '../../../shared/liveWording';
import { slowerDirectionGap } from '../../../shared/liveGapsNow';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { FilterPanel } from '../../components/Interval/FilterPanel';
import { useLiveVehiclesMapOverlay } from '../../context/LiveVehiclesMapOverlay';
import { LiveStatusPanel } from './components/LiveStatusPill';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { useViewport } from '../../context/ViewportContext';
import { ICON_BTN, TRANSITION_SLOW, SIDEBAR_CARD, SIDEBAR_CARD_MAX_H, Z_HEADER, PANEL_TITLE, SIDEBAR_PANEL_WIDTH } from '../../styles';
import { BOTTOM_SHEET_FIT_CONTENT, BOTTOM_SHEET_FRAME, BottomSheetHandle, bottomSheetBodyClass } from '../../components/ui/BottomSheet';
import LiveCityList, { BrowseLiveAgenciesLink } from './components/LiveCityList';
import RouteCardTitle from '../../components/RouteCardTitle';
import { useColorVision } from '../../context/ColorVisionContext';
import { agencyNameBySlug } from '../../../shared/agencyName';
import { countOf } from '../../../shared/overflowText';
import { groupsAfterCard, orderDirectionGroups, splitGroupsByDirection } from '../../../shared/liveGrouping';
import { CardDirectionRow, SidebarCardSection, SIDEBAR_CARD_BODY } from '../../components/Interval/cardUi';
import { buildRouteKey, splitRouteKey } from '../../../shared/routeKey';
import { useLiveGapsNowMany } from '../../hooks/useLiveGapsNow';
import { liveRouteKeyNow } from './liveVehicles/liveRouteKeyNow';
import { withOpenRouteGaps } from '../../utils/liveFrequencyColours';
import Panel, { PanelBody, PanelTitleBar } from '../../components/ui/Panel';
import LiveRoutePerformance from './components/LiveRoutePerformance';
import LiveRouteCardView from './components/LiveRouteCardView';
import { vehicleCardBack } from './liveVehicles/vehicleCardBack';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { loadingText, LIVE_NO_ROUTE_MATCHES, LIVE_NO_VEHICLES_ON_ROUTE, ABOUT_ATLAS, LIVE_TAB_LABEL, liveListTitle } from '../../../shared/noticeCopy';
import type { Props } from './liveVehicles/types';
import { directionSummary } from './liveVehicles/directionSummary';
import { LiveDestinationRows } from './liveVehicles/LiveDestinationRows';
import { useVehicleList } from './liveVehicles/useVehicleList';
import { useLiveStatusList } from './liveVehicles/useLiveStatusList';
import { useLiveRouteCard } from './liveVehicles/useLiveRouteCard';
import { useLiveMapOverlay } from './liveVehicles/useLiveMapOverlay';
import { useLiveSelectionState } from './liveVehicles/useLiveSelectionState';
import { useLiveFeedStatus } from './liveVehicles/useLiveFeedStatus';
import { useLiveResolvedVehicles } from './liveVehicles/useLiveResolvedVehicles';
import { useLiveMapActions } from './liveVehicles/useLiveMapActions';
import { useLiveRouteList } from './liveVehicles/useLiveRouteList';
import { useLiveSelectedRoute } from './liveVehicles/useLiveSelectedRoute';
import { useLiveDirection } from './liveVehicles/useLiveDirection';
import { useLiveDirectionModel } from './liveVehicles/useLiveDirectionModel';
import { useLiveCardSheet } from './liveVehicles/useLiveCardSheet';
import { useLiveRowModel } from './liveVehicles/useLiveRowModel';
import { RouteGroupList } from './liveVehicles/RouteGroupList';
import { LiveVehicleList } from './liveVehicles/LiveVehicleList';
import { LiveVehicleCard } from './liveVehicles/LiveVehicleCard';
import { LiveRouteFallbackCard } from './liveVehicles/LiveRouteFallbackCard';
import { LiveHeaderDot } from './liveVehicles/LiveHeaderDot';
import { OutsideViewHead } from './liveVehicles/OutsideViewHead';
import { PickVehicleList } from './liveVehicles/PickVehicleList';
import { VehicleNumberResults, useVehiclesByNumber } from './liveVehicles/VehicleNumberResults';
import { LiveNothingActive } from './liveVehicles/LiveNothingActive';

export { directionSummary };

/** The phone sheet renders at the page root, so it sits above the map's controls as the map's own route sheet does. */
function SheetPortal({ on, children }: { on: boolean; children: React.ReactNode }) {
  return on ? createPortal(children, document.body) : <>{children}</>;
}

export default function LiveVehicles({ agencies, settings, active, onInfoOpen, query, onSearchDone, layers = {}, selectionActive = false, routeRequest = null, onAgencyClick, dismissKey, onStopClick }: Props) {
  const { colorVisionFriendly } = useColorVision();
  const colorMode = colorVisionFriendly ? 'friendly' : 'default';
  const { setOverlay } = useLiveVehiclesMapOverlay();
  const { bounds, zoom } = useViewport();

  const {
    localLayers, setLocalLayers, routeLayer, routeFeature, cardRef, selectedRoute, setSelectedRoute, selectedRouteRef,
    vehicleFly, setVehicleFly, vehicleCard, setVehicleCard, vehiclePick, setVehiclePick,
    focusedVehicle, setFocusedVehicle, focusArea, setFocusArea, pendingRouteRef,
  } = useLiveSelectionState(layers);

  // CIV-6108: the route that arrived from a link hand-off (useLiveRouteRequest), by Live's key. The marker ends
  // when the route closes or another opens by hand, so only the link's own opening keeps a positioned link's view.
  const [linkRoute, setLinkRoute] = useState<string | null>(null);
  useEffect(() => { if (linkRoute && selectedRoute !== linkRoute) setLinkRoute(null); }, [linkRoute, selectedRoute]);
  const linkRouteKey = useMemo(() => {
    if (!linkRoute) return null;
    const { agencySlug: slug, routeId: rsn } = splitRouteKey(linkRoute);
    return liveRouteKeyNow(slug, slug ? routeLayer(slug) : undefined, rsn);
  }, [linkRoute, routeLayer]);

  const { isZoomedIn, visibleSlugs, vehiclesBySlug, headwaysBySlug, loadingBySlug, errorBySlug, degradedBySlug, nextPollAt, statusFeeds } = useLiveFeedStatus(active, agencies, bounds, zoom);

  const { tripDirections, setTripDirections, allVehicles, isLoading, errors } = useLiveResolvedVehicles({
    active, agencies, routeRequest, visibleSlugs, vehiclesBySlug, loadingBySlug, errorBySlug, routeLayer, selectedRoute,
    setSelectedRoute, setFocusedVehicle, setFocusArea, pendingRouteRef, onRequestOpen: setLinkRoute,
  });

  const { mapRouteKey, openVehicleCard } = useLiveMapActions({
    selectedRoute, selectedRouteRef, vehiclesBySlug, routeLayer, agencies, active, setOverlay, setLocalLayers,
    setSelectedRoute, setVehiclePick, setVehicleCard, setVehicleFly, setFocusedVehicle, setFocusArea,
  });

  const { routeGroups, displayedRouteGroups, vehiclesInViewport, monitoredRoutes, handlePlaceClick, offScreenOnly, sidebarRouteGroups, multipleAgencies, headerStatus, handleRouteClick, gapAgencies } = useLiveRouteList({
    allVehicles, query, layers, localLayers, bounds, visibleSlugs, agencies, statusFeeds, vehiclesBySlug,
    setFocusArea, setSelectedRoute, setFocusedVehicle,
  });

  // CIV-6107: the map lines' colours in Live come from the gaps between vehicles now (Studio's gaps-now reading and
  // 30 s refresh, asked once per agency in the list, never per route): the same answer the route list's gap reads (the
  // picked route's own line takes its card's readings, mapGaps below), carried to the map on the vehicles overlay. Its agencies are those with a vehicle on screen, not
  // narrowed by the search (CIV-6048: typing turned TTC's lines grey). Read while Live is on, route card open or not, so
  // an open route keeps its colours; off, the map's scheduled colours return at once.
  const gapsByAgency = useLiveGapsNowMany(gapAgencies, active);

  const {
    selectedGroup, cardVehicle, cardNowSec, followVehicle, endFollow, toggleFollow, measuredLateness, cardDirectionsReady, selectedAgencyName,
    selectedRouteLongName, selectedRouteType, selectedRouteModeLabel, modeWordFor, vehicleNounFor, selectedRouteModeWord,
    pickVehicles, cardAnalysis, cardAnalysisSettled, directionLabels,
  } = useLiveSelectedRoute({
    routeGroups, selectedRoute, vehicleCard, vehiclePick, vehiclesBySlug, allVehicles, routeLayer, routeFeature, agencies,
    tripDirections, setTripDirections,
  });

  const { selectedDirection, setSelectedDirection } = useLiveDirection({
    dismissKey, active, selectedRoute, selectedGroup, cardVehicle, pendingRouteRef, openVehicleCard,
    setVehicleCard, setVehiclePick, setSelectedRoute, setFocusedVehicle,
  });

  const { listVehicles, vehiclesByDirection, canGroupByDirection, focus, cardRows, drawnDirections } = useLiveDirectionModel({
    selectedGroup, selectedRoute, selectedDirection, cardVehicle, routeLayer, agencies, directionLabels,
  });
  const destination = selectedDirection;

  // A vehicle card stop opens the stop's card (the main map flies to it there): Follow ends first, or it eases the map straight back to the vehicle.
  const handleStopClick = (compositeId: string) => { endFollow(); onStopClick?.(compositeId); };

  const cardVehicleId = cardVehicle?.id ?? null;

  const { selectedRouteHeadwayLine, requestedRouteNote, cardOpen, sheetMode, frameStyle, sheetExpanded, sheetHandle } = useLiveCardSheet({
    selectedRoute, selectedGroup, selectedDirection, cardVehicle, pickVehicles, headwaysBySlug, errorBySlug, isLoading, routeLayer, agencies,
  });

  const { allListed, vehiclesOpen, setVehiclesOpen } = useVehicleList({ destination, vehiclesByDirection, listVehicles, selectedGroup, routeLayer, selectedRoute, selectedDirection });

  const foundVehicles = useVehiclesByNumber(allVehicles, query);
  const totalVehicles = allVehicles.length;
  const hasAnyError = errors.length > 0 && totalVehicles === 0;
  const { liveStatusFeeds, liveListOpen, liveListRef } = useLiveStatusList(active, hasAnyError, nextPollAt);

  const liveCard = useLiveRouteCard(selectedGroup, selectedRoute, routeLayer, agencies);
  const { routeCard, scheduledRowsFor, noTripsAt } = liveCard;

  const { destinationGaps, onDestinationGaps, shownDirs, onShownDirections, liveRowFor, sectionGroups } = useLiveRowModel({
    selectedRoute, selectedGroup, vehiclesByDirection, selectedRouteModeWord, routeCard, canGroupByDirection, directionLabels, setSelectedDirection, cardRows, drawnDirections,
  });
  // The open route's line takes its card's own readings, as Studio's does; every other line keeps the reader's (withOpenRouteGaps).
  const mapGaps = React.useMemo(() => {
    if (!selectedGroup) return gapsByAgency;
    const slug = selectedGroup.agencySlug, short = selectedGroup.routeShortName;
    const geoKey = liveRouteKeyNow(slug, routeLayer(slug), short);
    const keys = [...new Set([short, ...(geoKey ? [splitRouteKey(geoKey).routeId] : [])])];
    return withOpenRouteGaps(gapsByAgency, slug, keys, destinationGaps);
  }, [selectedGroup, gapsByAgency, routeLayer, destinationGaps]);
  useLiveMapOverlay({ active, allVehicles, focusedVehicle, vehicleFly, cardVehicleId, mapRouteKey, linkRouteKey, focus, focusArea, cardRef, setOverlay, openVehicleCard, setVehiclePick, followVehicle, onFollowEnd: endFollow, gapsByAgency: mapGaps });
  // CIV-6089: the route list's live spacing, from the gaps-now answer above (the card reading and map line
  // colours' one source, asked once per agency for both), its slower direction per route; a route with no
  // reading there is absent and keeps its vehicle count. The answer keys routes by their analysis key: the
  // shape's own route id for the short name (liveRouteKeyNow), else the short name itself, which most
  // agencies' analysis files are keyed by.
  const routeListGaps = React.useMemo(() => {
    const out = new Map<string, LiveRowGap>();
    for (const g of sidebarRouteGroups) {
      const agencyGaps = gapsByAgency[g.agencySlug];
      if (!agencyGaps) continue;
      const geoKey = liveRouteKeyNow(g.agencySlug, routeLayer(g.agencySlug), g.routeShortName);
      const geoId = geoKey ? splitRouteKey(geoKey).routeId : null;
      const gap = slowerDirectionGap((geoId ? agencyGaps.routes[geoId] : undefined) ?? agencyGaps.routes[g.routeShortName]);
      if (gap) out.set(buildRouteKey(g.agencySlug, g.routeShortName), gap);
    }
    return out;
  }, [sidebarRouteGroups, gapsByAgency, routeLayer]);
  // Hooks stay above this return (hooksBeforeEarlyReturn guard, #1812).
  if (!active) return null;

  const hasLiveElsewhere = offScreenOnly && !query;
  const fade = selectionActive ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto';

  const cardDirectionLabel = cardVehicle?.directionId != null ? directionLabels.get(cardVehicle.directionId) : undefined;
  // The vehicle card is a few lines: on phones its sheet is only as tall as they are, up to the route card's short height (CIV-1413 D).
  const vehicleCardOpen = !!(selectedGroup && cardVehicle);
  // The report flag's title names the agency as the card's back link does (CIV-1795), never the address.
  const reportAgency = selectedGroup ? agencies.find(a => a.slug === selectedGroup.agencySlug) : undefined;
  const reportAgencyName = reportAgency ? agencyNameBySlug(agencies, reportAgency.slug) : null;
  // The same title on the vehicle card and the direction list.
  const routeCardTitle = selectedGroup ? (
    <RouteCardTitle
      routeShortName={selectedGroup.routeShortName}
      routeLongName={selectedRouteLongName}
      routeType={selectedRouteType}
      agencySlug={selectedGroup.agencySlug}
      agencyName={selectedAgencyName}
      onAgencyClick={onAgencyClick ? () => onAgencyClick(selectedGroup.agencySlug) : undefined}
      showAgency={false}
    />
  ) : null;
  // Live's own sections of the route card, the same in the map's route card and in the fallback while its route layer
  // loads. `claimed`: the destinations the card's rows already carry (#1877); only the rest are listed here.
  // `onRows`: the route card's rows carry the destinations (#1877), so "Right now" draws nothing and passes its gaps up.
  // The open destination's vehicles, one row each; listed right under that destination's row (Ryan, 2026-11-27).
  const vehicleListEl = (
    <LiveVehicleList
      vehicles={allListed}
      colorMode={colorMode}
      selectedRouteModeWord={selectedRouteModeWord}
      onVehicleClick={v => {
        setVehicleFly({ lat: v.lat, lon: v.lon, ts: Date.now() });
        setFocusedVehicle({ id: v.id, lat: v.lat, lon: v.lon, ts: Date.now() });
        setVehicleCard({ routeKey: buildRouteKey(v.agencySlug, v.routeShortName), id: v.id, from: 'route' });
      }}
    />
  );
  const destinationRows = (groups: readonly (readonly [string, LiveVehicle[]])[]) => (
    <LiveDestinationRows
      groups={groups}
      modeWord={selectedRouteModeWord}
      routeShortName={selectedGroup?.routeShortName ?? ''}
      routeLongName={routeCard?.currentRoute.routeLongName ?? ''}
      openRow={destination}
      onToggle={key => setSelectedDirection(destination === key ? null : key)}
      vehicleList={vehicleListEl}
    />
  );
  const directionExtra = (dirId: number) => destinationRows(sectionGroups.get(dirId) ?? []);
  const inSections = new Set([...sectionGroups.values()].flat().map(([key]) => key));
  const liveRouteSections = (claimed: ReadonlySet<string>, onRows = false) => {
    if (!selectedGroup) return null;
    // CIV-3158 follow-up: under the card's rows, vehicles whose direction can't be told get no row of their own, as in Studio
    // (groupsAfterCard, the one rule both read).
    const ordered = orderDirectionGroups(vehiclesByDirection ?? new Map(), directionLabels);
    const open = onRows ? groupsAfterCard(ordered, claimed, sectionGroups) : ordered.filter(([dirKey]) => !claimed.has(dirKey));
    // Atlas-Internal#1918: under the card's rows, the destinations no row carries keep their own rows while another one is open
    // (they were hidden then, so their vehicles were on no row at all), each opening its vehicles under it, as Studio's do.
    const ownRows = onRows && selectedGroup.vehicles.length > 0 && canGroupByDirection;
    const grouped = selectedGroup.vehicles.length > 0 && canGroupByDirection && !destination;
    // #1619: groups under a direction's figures block are listed there only; the rest stay in the list after.
    const split = splitGroupsByDirection(open, new Set(grouped ? shownDirs : []));
    const unclaimed = split.rest;
    const directionRow = ([dirKey, vehicles]: readonly [string, LiveVehicle[]]) => (
      <CardDirectionRow
        key={dirKey}
        label={dirKey}
        labelEnd={directionSummary(vehicles, selectedRouteModeWord)}
        onClick={() => setSelectedDirection(dirKey)}
        chevron
      />
    );
    return (
    <>
      <LiveRoutePerformance
        key={selectedRoute ?? ''}
        slug={selectedGroup.agencySlug}
        routeShortName={selectedGroup.routeShortName}
        vehicles={selectedGroup.vehicles}
        feedDegraded={!!degradedBySlug[selectedGroup.agencySlug] || !!errorBySlug[selectedGroup.agencySlug]}
        scheduledRowsFor={scheduledRowsFor}
        noTripsAt={noTripsAt}
        onDestinationGaps={onRows ? onDestinationGaps : undefined}
        rowVehicles={vehiclesByDirection ?? undefined}
        staleInHeading={false}
        onShownDirections={onShownDirections}
        directionFooter={grouped ? id => split.byDirection.get(id)?.map(directionRow) ?? null : undefined}
      />
      {/* An open destination that a row carries lists its vehicles under that row, never here. */}
      {ownRows ? (open.length > 0 && <SidebarCardSection>{destinationRows(open)}</SidebarCardSection>) : !(grouped && unclaimed.length === 0) && !(onRows && destination != null && (claimed.has(destination) || inSections.has(destination))) && <SidebarCardSection label={destination ?? (vehiclesOpen ? selectedRouteHeadwayLine : null) ?? undefined}>
        {/* Match static route cards: destinations first, live vehicles second. */}
        {selectedGroup.vehicles.length === 0 ? (
          <PanelEmpty>{LIVE_NO_VEHICLES_ON_ROUTE}</PanelEmpty>
        ) : grouped ? (
          unclaimed.map(directionRow)
        ) : !vehiclesOpen && !destination ? (
          // CIV-2901 (mock v2): the vehicle list waits behind "N vehicles ›"; the counts per destination are in Right now above.
          <CardDirectionRow label={countOf(allListed.length, 'vehicle')} labelWeight="regular" chevron onClick={() => setVehiclesOpen(true)} />
        ) : (
          vehicleListEl
        )}
      </SidebarCardSection>}
    </>
    );
  };
  const cardBody = selectedGroup && cardVehicle ? (
    <LiveVehicleCard
      selectedGroup={selectedGroup}
      cardVehicle={cardVehicle}
      routeCardTitle={routeCardTitle}
      reportAgencyName={reportAgencyName}
      hasAgencies={agencies.length > 0}
      selectedAgencyName={selectedAgencyName}
      allListed={allListed}
      selectedRouteModeWord={selectedRouteModeWord}
      selectedRouteModeLabel={selectedRouteModeLabel}
      cardDirectionLabel={cardDirectionLabel}
      cardAnalysis={cardAnalysis}
      cardAnalysisSettled={cardAnalysisSettled}
      cardDirectionsReady={cardDirectionsReady}
      cardNowSec={cardNowSec}
      measuredLateness={measuredLateness}
      colorMode={colorMode}
      backTo={vehicleCardBack(vehicleCard?.from ?? 'map', selectedGroup.displayName).label}
      following={followVehicle != null}
      onFollow={toggleFollow}
      onStopClick={handleStopClick}
      mapStops={routeLayer(selectedGroup.agencySlug)}
      onBack={() => {
        // CIV-5302 (#1660, Ryan: "clicking back to live brings me to the wrong screen"): a card opened from the route card
        // goes back to that card as it was (its open direction and list kept); one opened from the map goes back to Live.
        const back = vehicleCardBack(vehicleCard?.from ?? 'map', selectedGroup.displayName);
        setVehicleCard(null);
        setFocusedVehicle(null);
        if (!back.keepRoute) { setSelectedDirection(null); setSelectedRoute(null); }
      }}
    />
  ) : selectedGroup && routeCard ? (
    <LiveRouteCardView
      live={{ ...liveCard, routeCard }}
      slug={selectedGroup.agencySlug}
      routeShortName={selectedGroup.routeShortName}
      modeWord={selectedRouteModeWord}
      vehicles={selectedGroup.vehicles}
      onClose={() => { setSelectedRoute(null); setFocusedVehicle(null); }}
      // One back link, "Back to Live" (CIV-2041), however the card was opened: an open destination's vehicles sit under
      // its row now, so there is no destination view to step back from.
      back={{ to: LIVE_TAB_LABEL, onClick: () => { setSelectedDirection(null); setSelectedRoute(null); setFocusedVehicle(null); } }}
      onInfoOpen={onInfoOpen}
      extra={claimed => liveRouteSections(claimed, true)}
      rowLive={f => { const r = liveRowFor(f); return r && destination === r.key ? { ...r, below: vehicleListEl } : r; }}
      sharedLive={dirId => destinationGaps.get(dirId)?.get(LIVE_SHARED_GAP_KEY)}
      directionExtra={directionExtra}
    />
  ) : selectedGroup ? (
    // The route layer hasn't loaded (or has no such route): Live's own header over the same sections.
    <LiveRouteFallbackCard
      selectedGroup={selectedGroup}
      routeCardTitle={routeCardTitle}
      reportAgencyName={reportAgencyName}
      hasAgencies={agencies.length > 0}
      selectedAgencyName={selectedAgencyName}
      selectedDirection={selectedDirection}
      allListed={allListed}
      onBack={() => { setSelectedDirection(null); setSelectedRoute(null); setFocusedVehicle(null); }}
      sections={liveRouteSections(new Set())}
    />
  ) : null;

  return (
    <div className="relative h-full w-full overflow-hidden pointer-events-none" inert={!active}>
      <SheetPortal on={sheetMode}>
      <div
        ref={cardRef}
        className={sheetMode
          ? `${BOTTOM_SHEET_FRAME} ${fade}`
          : `${SIDEBAR_CARD} ${SIDEBAR_PANEL_WIDTH} ${SIDEBAR_CARD_MAX_H} flex flex-col gap-3 transition-opacity ${TRANSITION_SLOW} ${fade}`}
        style={sheetMode ? undefined : frameStyle}
      >
        {liveListOpen && liveStatusFeeds && <LiveStatusPanel ref={liveListRef} feeds={liveStatusFeeds} />}
        {cardOpen ? (
          // The report form takes the card's width (CIV-932), as History's card does (CIV-1117).
          <div data-report-anchor="true" className={sheetMode ? bottomSheetBodyClass(sheetExpanded, vehicleCardOpen ? BOTTOM_SHEET_FIT_CONTENT : undefined) : SIDEBAR_CARD_BODY}>
            {sheetMode && <BottomSheetHandle expanded={sheetExpanded} handle={sheetHandle} />}
            {cardBody}
          </div>
        ) : (
        <Panel enter>

          {/* Header */}
          {!selectedGroup && (
            <PanelTitleBar>
              <LiveHeaderDot isZoomedIn={isZoomedIn} headerStatus={headerStatus} vehiclesInViewport={vehiclesInViewport} isLoading={isLoading} hasAnyError={hasAnyError} hasLiveElsewhere={hasLiveElsewhere} />
              {/* CIV-2902 (Ryan, 2026-11-24, "1"): the header just says "Live"; problems stay in the bottom-right pill. */}
              <span className={PANEL_TITLE}>{liveListTitle(null)}</span>
            </PanelTitleBar>
          )}

          {/* Content */}
          <PanelBody>
            {/* CIV-6048: not while something is typed, when the open route is only filtered out of the list, not stopped. */}
            {requestedRouteNote && !query && <PanelEmpty>{requestedRouteNote}</PanelEmpty>}
            {pickVehicles.length > 1 ? (
              <PickVehicleList pickVehicles={pickVehicles} colorMode={colorMode} modeWordFor={modeWordFor} vehicleNounFor={vehicleNounFor} onPick={openVehicleCard} />
            ) : foundVehicles.length > 0 ? (
              <>
                <VehicleNumberResults found={foundVehicles} colorMode={colorMode} modeWordFor={modeWordFor} vehicleNounFor={vehicleNounFor} onOpen={openVehicleCard} onSearchDone={onSearchDone} />
                {sidebarRouteGroups.length > 0 && <RouteGroupList groups={sidebarRouteGroups} selectedRoute={selectedRoute} colorMode={colorMode} multipleAgencies={multipleAgencies} agencies={agencies} gaps={routeListGaps} onRouteClick={handleRouteClick} />}
              </>
            ) : !isZoomedIn || (visibleSlugs.length === 0 && !isLoading) ? (
              // The Live city list, shown when nothing is trackable here (shared with Studio, CIV-3188).
              <LiveCityList agencies={agencies} onPick={handlePlaceClick} onInfoOpen={onInfoOpen} />
            ) : isLoading && totalVehicles === 0 ? (
              <PanelEmpty kind="loading">{loadingText('live vehicles')}</PanelEmpty>
            ) : hasAnyError ? (
              // CIV-1768 (Ryan): every feed in view down reads only in the map's loading badge, "Unable to load ·
              // Retrying in 12s"; the panel adds no second line saying the same.
              null
            ) : displayedRouteGroups.length === 0 && routeGroups.length === 0 ? (
              query ? (
                <PanelEmpty>{LIVE_NO_ROUTE_MATCHES}</PanelEmpty>
              ) : (
                <LiveNothingActive monitoredRoutes={monitoredRoutes} onInfoOpen={onInfoOpen} />
              )
            ) : (
              <>
                {offScreenOnly && !query && (
                  <OutsideViewHead vehicles={totalVehicles} />
                )}
                <RouteGroupList groups={sidebarRouteGroups} selectedRoute={selectedRoute} colorMode={colorMode} multipleAgencies={multipleAgencies} agencies={agencies} gaps={routeListGaps} onRouteClick={handleRouteClick} />
                {offScreenOnly && !query && (
                  <BrowseLiveAgenciesLink onInfoOpen={onInfoOpen} />
                )}
              </>
            )}
          </PanelBody>
        </Panel>
        )}
      </div>
      </SheetPortal>

      {/* Toolbar */}
      <div data-map-overlay="live-toolbar" className={`absolute top-6 right-6 ${Z_HEADER} flex items-center gap-1.5 pointer-events-auto`}>
        {/* CIV-3813: light/dark sits in the main map's Settings menu, the same component, never a button of Live's own. */}
        <FilterPanel {...settings} />
        {onInfoOpen && (
          <button onClick={() => onInfoOpen('about')} className={ICON_BTN} aria-label={ABOUT_ATLAS}>
            <Info className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
