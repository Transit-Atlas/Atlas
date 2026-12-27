import React from 'react';
import SelectionLoadPanel, { SelectionNoticePanel } from '../../components/Interval/SelectionLoadPanel';
import { useNearbyRoutes } from '../../hooks/useNearbyRoutes';
import { NearbyRoutesPanel } from '../../components/Interval/NearbyRoutesPanel';
import { MapErrorsPanel } from '../../components/Interval/MapErrorsPill';
import { AgencyCard, type AgencyCardFilters } from '../../components/Interval/AgencyCard';
import type { Agency } from '../../App';
import { searchOverlayHidesPanel } from '../../../shared/format';
import { onDemandSelectionZoneId } from '../../utils/onDemandSelection';
import { useMissingLinkCard } from '../../hooks/useMissingLinkCard';
import { AGENCY_NOT_FOUND, ON_DEMAND_NOT_FOUND, noServiceOnDayNotice, ROUTE_NOT_FOUND, STOP_NOT_FOUND, stoppedRouteText } from '../../../shared/noticeCopy';
import type { MissingRoute } from '../../utils/routeSelection';
import type { IntervalProps } from './intervalProps';
import { useCardFocus } from '../../hooks/useCardFocus';

export function SelectionCards({ showUi, showSelectionUi, agencies, layers, day, period, maxHeadway, selectedModes, hideSpan, hideLimitedService, sidebarLeft, searchBarWidth, onInfoOpen, onAgencyCardClose, searchFocused, query, selectedRoute, setSelectedRoute, selectedStop, selectedAgencySlug, setSelectedAgencySlug, disambiguationRoutes, selectedOnDemandSlug, selectedOnDemandZoneId, setOnDemandStopAgencySlug, handleOnDemandZoneClick, agencyCardRef, closeAgencyCard, clearMapSelection, missingRoute, setMissingRoute, missingLinkCard, dismissMissingLinkCard, failedSlugs, unpublishedSlugs, mapErrorsShown, mapErrorsPanelRef, listedMapErrors, nearYouShown, nearbyPanelRef, nearbyRoutes, isLoading, openNearYouRoute, userLocation }: {
  showUi: boolean;
  showSelectionUi: boolean;
  agencies: Agency[];
  layers: Record<string, GeoJSON.FeatureCollection>;
  sidebarLeft: IntervalProps['sidebarLeft'];
  searchBarWidth: IntervalProps['searchBarWidth'];
  onInfoOpen: IntervalProps['onInfoOpen'];
  onAgencyCardClose: IntervalProps['onAgencyCardClose'];
  searchFocused: boolean;
  query: string;
  selectedRoute: string | null;
  setSelectedRoute: (route: string | null) => void;
  selectedStop: string | null;
  selectedAgencySlug: string | null | undefined;
  setSelectedAgencySlug: IntervalProps['setSelectedAgencySlug'];
  disambiguationRoutes: string[] | null;
  selectedOnDemandSlug: string | null;
  selectedOnDemandZoneId: ReturnType<typeof onDemandSelectionZoneId>;
  setOnDemandStopAgencySlug: (slug: string | null) => void;
  handleOnDemandZoneClick: (zone: { slug: string; zoneId: string }) => void;
  agencyCardRef: React.RefObject<HTMLDivElement | null>;
  closeAgencyCard: () => void;
  clearMapSelection: () => void;
  missingRoute: MissingRoute | null;
  setMissingRoute: (missing: MissingRoute | null) => void;
  missingLinkCard: ReturnType<typeof useMissingLinkCard>['missing'];
  dismissMissingLinkCard: () => void;
  failedSlugs: Set<string>;
  unpublishedSlugs: Set<string>;
  mapErrorsShown: boolean;
  mapErrorsPanelRef: React.RefObject<HTMLDivElement | null>;
  listedMapErrors: string[] | null;
  nearYouShown: boolean;
  nearbyPanelRef: React.RefObject<HTMLDivElement | null>;
  nearbyRoutes: ReturnType<typeof useNearbyRoutes>;
  isLoading: boolean;
  openNearYouRoute: (key: string | null) => void;
  userLocation: { lat: number; lon: number } | null;
} & AgencyCardFilters) {
  // CIV-2083: props a component gets the same way in two places, passed once.
  // The agency card's, in its on-demand and agency views.
  const agencyCardProps = { layers, day, period, maxHeadway, selectedModes, hideSpan, hideLimitedService, sidebarLeft, searchBarWidth, onInfoOpen, onClose: closeAgencyCard };
  // CIV-7391: keyboard focus follows the agency card, on the same conditions as the two that draw it below.
  const cardSlug = (showUi || showSelectionUi) && !selectedRoute && !selectedStop && !disambiguationRoutes?.length && !searchOverlayHidesPanel(searchFocused, query)
    ? selectedOnDemandSlug || selectedAgencySlug : null;
  useCardFocus(agencyCardRef, cardSlug && agencies.some(a => a.slug === cardSlug) ? cardSlug : null);
  return (
    <>
      {(showUi || showSelectionUi) && selectedOnDemandSlug && !selectedRoute && !selectedStop && !disambiguationRoutes?.length && !searchOverlayHidesPanel(searchFocused, query) && (() => {
        const agency = agencies.find(a => a.slug === selectedOnDemandSlug);
        return agency ? (
          <AgencyCard
            ref={agencyCardRef}
            agency={agency}
            {...agencyCardProps}
            onRouteSelect={() => {}}
            onDemandFocus
            onDemandZoneId={selectedOnDemandZoneId}
            onBackToAgency={setSelectedAgencySlug ? () => { setOnDemandStopAgencySlug(null); setSelectedAgencySlug(agency.slug); } : undefined}
            onSelectOnDemandZone={zoneId => handleOnDemandZoneClick({ slug: agency.slug, zoneId })}
          />
        ) : null;
      })()}

      {(showUi || showSelectionUi) && selectedStop && !selectedRoute && (() => {
        // N36: a link to a stop that isn't in the agency's data, once that data has loaded.
        const [slug, stopId] = selectedStop.split('::');
        const fc = layers[slug];
        if (!fc || !stopId || fc.features.some(f => (f.properties as { stopId?: string } | null)?.stopId === stopId)) return null;
        return <SelectionNoticePanel message={STOP_NOT_FOUND} onClose={clearMapSelection} sidebarLeft={sidebarLeft} searchBarWidth={searchBarWidth} />;
      })()}

      {(showUi || showSelectionUi) && missingLinkCard && !missingRoute && (
        <SelectionNoticePanel
          message={missingLinkCard === 'stop' ? STOP_NOT_FOUND : ON_DEMAND_NOT_FOUND}
          onClose={dismissMissingLinkCard}
          sidebarLeft={sidebarLeft}
          searchBarWidth={searchBarWidth}
        />
      )}

      {(showUi || showSelectionUi) && missingRoute && !selectedRoute && !selectedStop && !selectedAgencySlug && (
        <SelectionNoticePanel
          message={missingRoute.backOn ? stoppedRouteText(missingRoute.backOn) : missingRoute.found ? noServiceOnDayNotice('route', day) : ROUTE_NOT_FOUND}
          onClose={() => setMissingRoute(null)}
          sidebarLeft={sidebarLeft}
          searchBarWidth={searchBarWidth}
        />
      )}

      {(showUi || showSelectionUi) && selectedAgencySlug && !selectedOnDemandSlug && !selectedRoute && !selectedStop && !disambiguationRoutes?.length && !searchOverlayHidesPanel(searchFocused, query) && (() => {
        const agency = agencies.find(a => a.slug === selectedAgencySlug);
        // N30: a link to an agency this view doesn't list, once the list has loaded.
        if (!agency && agencies.length > 0) {
          return <SelectionNoticePanel message={AGENCY_NOT_FOUND} onClose={closeAgencyCard} sidebarLeft={sidebarLeft} searchBarWidth={searchBarWidth} />;
        }
        return agency ? (
          <AgencyCard
            ref={agencyCardRef}
            agency={agency}
            {...agencyCardProps}
            onRouteSelect={(key) => { setSelectedRoute(key); onAgencyCardClose?.(); }}
            loadFailed={failedSlugs.has(agency.slug)}
            unpublished={unpublishedSlugs.has(agency.slug)}
          />
        ) : null;
      })()}

      {(showUi || showSelectionUi) && (() => {
        const key = selectedRoute ?? selectedStop;
        const slug = key ? key.split('::')[0] : null;
        if (!key || !slug || layers[slug]) return null;
        // An agency this view does not list (filtered out, or on-demand only) has no card to wait for.
        if (!agencies.some(a => a.slug === slug && !a.onDemandOnly)) return null;
        return (
          <SelectionLoadPanel
            key={key}
            kind={selectedRoute ? 'route' : 'stop'}
            failed={failedSlugs.has(slug)}
            onClose={clearMapSelection}
            sidebarLeft={sidebarLeft}
            searchBarWidth={searchBarWidth}
          />
        );
      })()}

      {mapErrorsShown && (
        <MapErrorsPanel
          ref={mapErrorsPanelRef}
          messages={listedMapErrors!}
          sidebarLeft={sidebarLeft}
          searchBarWidth={searchBarWidth}
        />
      )}

      {nearYouShown && (
        <NearbyRoutesPanel
          ref={nearbyPanelRef}
          routes={nearbyRoutes}
          loading={isLoading}
          setSelectedRoute={openNearYouRoute}
          sidebarLeft={sidebarLeft}
          searchBarWidth={searchBarWidth}
          point={userLocation}
          day={day}
          period={period}
        />
      )}
    </>
  );
}
