import { useMediaQuery, PHONE_MEDIA_QUERY } from '../../../hooks/useMediaQuery';
import { useSidebarFrame } from '../../../context/SidebarFrame';
import { useBottomSheet } from '../../../components/ui/BottomSheet';
import type { Agency } from '../../../App';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import type { RouteGroup, RouteLayerFn } from './types';
import { useSelectedRouteHeadwayLine, useRequestedRouteNote } from './useSelectedRouteNotes';

type Feeds = ReturnType<typeof import('../../../hooks/useLiveFeeds').useLiveFeeds>;

type Args = {
  selectedRoute: string | null;
  selectedGroup: RouteGroup | null;
  selectedDirection: string | null;
  cardVehicle: LiveVehicle | null;
  pickVehicles: LiveVehicle[];
  headwaysBySlug: Feeds['headwaysBySlug'];
  errorBySlug: Feeds['errorBySlug'];
  isLoading: boolean;
  routeLayer: RouteLayerFn;
  agencies: Agency[];
};

/** The route's headway line and request note, and whether the card sits in the phone's bottom sheet. */
export function useLiveCardSheet({ selectedRoute, selectedGroup, selectedDirection, cardVehicle, pickVehicles, headwaysBySlug, errorBySlug, isLoading, routeLayer, agencies }: Args) {
  const selectedRouteHeadwayLine = useSelectedRouteHeadwayLine(selectedGroup, headwaysBySlug, routeLayer, agencies);



  const requestedRouteNote = useRequestedRouteNote(selectedRoute, selectedGroup, isLoading, agencies, errorBySlug, routeLayer);

  // A route or vehicle card opens in the map card's body; on phones, in its bottom sheet (as SidebarControls).
  const cardOpen = !!selectedGroup && pickVehicles.length <= 1;
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  const sheetMode = isPhone && cardOpen;
  const { style: frameStyle } = useSidebarFrame();
  const { expanded: sheetExpanded, handle: sheetHandle } = useBottomSheet(cardOpen ? `${selectedRoute}|${cardVehicle?.id ?? ''}|${selectedDirection ?? ''}` : null);

  return { selectedRouteHeadwayLine, requestedRouteNote, cardOpen, sheetMode, frameStyle, sheetExpanded, sheetHandle };
}
