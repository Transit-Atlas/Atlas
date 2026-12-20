import type { OpenInfoFn } from '../../../components/InfoPanel';
import type { Agency } from '../../../App';
import type { StudioGeneralSettings } from '../../studio/StudioSettings';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';

export interface Props {
  agencies: Agency[];
  /**
   * CIV-3813 (Ryan, 2026-12-02, picked 1: "keep it in Settings everywhere, and Live matches"): App's general settings
   * (light/dark, map key, data saver), shown in the main map's own Settings menu (FilterPanel), as Studio does (CIV-2006).
   */
  settings: StudioGeneralSettings;
  active: boolean;
  onInfoOpen?: OpenInfoFn;
  query: string;
  /** Clears the search box: a vehicle found by its number was opened (CIV-6048). */
  onSearchDone?: () => void;
  layers?: Record<string, GeoJSON.FeatureCollection>;
  selectionActive?: boolean;
  /** A route picked on the map or in a link, handed over from the main map. */
  routeRequest?: { slug: string; routeShortName: string; ts: number } | null;
  /** Opens the agency's page (the route card's agency name links there, like the regular card). */
  onAgencyClick?: (slug: string) => void;
  /** Bumped by an empty-map click or Escape: the open route or vehicle card closes, as the regular map's does (CIV-3816). */
  dismissKey?: number;
  /** CIV-6092: a vehicle card stop opens that stop's card, through the main map's own stop selection (App's pending stop). */
  onStopClick?: (compositeId: string) => void;
}

export interface RouteGroup {
  agencySlug: string;
  routeShortName: string;
  displayName: string;
  vehicles: LiveVehicle[];
  lateCount: number;
  earlyCount: number;
  dominantStatus: LiveVehicle['status'];
}

/** A route by its agency and the number riders know: all a card or list needs of a RouteGroup. */
export type RouteId = Pick<RouteGroup, 'agencySlug' | 'routeShortName'>;

export type RouteLayerFn = (slug: string) => GeoJSON.FeatureCollection | undefined;
export type ColorMode = 'friendly' | 'default';
export type VehicleFly = { lat: number; lon: number; ts: number };
export type FocusedVehicle = { id: string; lat: number; lon: number; ts: number };
export type FocusArea = { bounds: [number, number, number, number]; minZoom?: number; ts: number };

export type SetState<T> = React.Dispatch<React.SetStateAction<T>>;
