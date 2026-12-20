import { isInCardLayer } from '../../utils/cardLayer';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NetworkGapsNow } from '../../../shared/liveGapsNow';
import { useLiveVehiclesMapOverlay, type LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { useAgencies } from '../../hooks/useAgencies';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { useLiveFeeds } from '../../hooks/useLiveFeeds';
import { useLiveViewUrl } from '../../hooks/useLiveView';
import { resolveLiveVehicles } from '../../utils/liveResolveVehicles';
import type { MapFocus } from '../../utils/routeFocus';
import { findLiveRouteRow, liveRouteNumber } from '../../../shared/liveAgency';
import { routeFeatureForShortName } from '../../../shared/routeKey';
import { liveRouteKeyNow } from '../live/liveVehicles/liveRouteKeyNow';
import { useStatusFeeds } from '../live/liveVehicles/useLiveFeedStatus';
import { useLiveStatusList } from '../live/liveVehicles/useLiveStatusList';
import { useFollowVehicle } from '../live/liveVehicles/useFollowVehicle';
import { useLiveMapOverlay } from '../live/liveVehicles/useLiveMapOverlay';
import { useSelectedRouteInfo } from '../live/liveVehicles/useSelectedRouteInfo';
import type { VehicleCardFrom } from '../live/liveVehicles/vehicleCardBack';
import type { FocusedVehicle, VehicleFly } from '../live/liveVehicles/types';

const NO_VEHICLES: LiveVehicle[] = [];

/** CIV-5994: the open vehicle on Studio's Live page and what opens, closes and lists vehicles. */
export interface StudioBuses {
  /** The agency's feed as the page last polled it, every route: the open route's card reads this one, never a poll of its own (CIV-6304: the map and the card could show two moments). `answered`: it has given vehicles or an error. */
  feed: { vehicles: LiveVehicle[]; answered: boolean; down: boolean; error: string | null };
  /** The open vehicle's card: the vehicle and where it was opened from; null with none open. */
  card: { id: string; from: VehicleCardFrom } | null;
  /** CIV-6003: whether the map stays on the open vehicle, and its card's Follow icon. */
  following: boolean;
  toggleFollow: () => void;
  openVehicle: (v: LiveVehicle) => void;
  /** CIV-6092: a vehicle card stop opens that stop's card, through the page's own map pick (its composite id and the vehicle's direction, for a page showing the other way); absent where the page has no stop pick, and its stops stay plain text. */
  onStopClick?: (compositeId: string) => void;
  /** Moves the map to a stop opened from the vehicle card and ends Follow, so the map stays at the stop; the page asks only when the stop is off screen. */
  flyToStop?: (lonLat: [number, number]) => void;
  /** Ends Follow without moving the map: a vehicle card stop already in view opens its card with no move, and Follow ends all the same. */
  endFollow?: () => void;
  /** Closes the vehicle's card, back to its route's card. */
  closeVehicle: () => void;
  /** The vehicles of the open destination, which stay at full strength on the map; null for the whole route. */
  setFocusIds: (ids: string | null) => void;
  /** The open destination on the route's own panel, its vehicles listed under its row; null with none open. */
  openRow: string | null;
  setOpenRow: (key: string | null) => void;
  /** Overlapping vehicles under the last click, to pick one from. */
  pickVehicles: LiveVehicle[];
  modeWordFor: ReturnType<typeof useSelectedRouteInfo>['modeWordFor'];
  vehicleNounFor: ReturnType<typeof useSelectedRouteInfo>['vehicleNounFor'];
}

export interface StudioLiveVehicles {
  vehicles: LiveVehicle[];
  /** Whether the feed has answered yet (vehicles or an error). */
  answered: boolean;
  feedError: string | null;
  buses: StudioBuses;
  /** An empty map click: closes the open list of overlapping vehicles, and says whether that list or the feed status list was open. */
  closeLists: () => boolean;
  /** CIV-6107: colours every route's line by this live answer, as main Live does; null: the schedule's colours. */
  setLineGaps: (gaps: NetworkGapsNow | null) => void;
  /** CIV-6094: the routes the agency card's picked mode pill leaves: the map keeps only their vehicles and lines; null: every route. */
  setModeRoutes: (names: ReadonlySet<string> | null) => void;
  /** CIV-5999: main Live's feed status: the list its bottom-bar button opens. */
  status: ReturnType<typeof useLiveStatusList>;
  /** The page's panel, which the map keeps a picked vehicle clear of. */
  cardRef: React.RefObject<HTMLDivElement | null>;
}

type RouteRows = Parameters<typeof findLiveRouteRow>[0];

/**
 * CIV-5723 (Ryan: ""Live was not built to show live vehicle locations" is an obscene thing to say"): every Studio Live page,
 * with weekly figures or without (CIV-3188 b), draws the agency's current vehicles with the Live map's own vehicle layer;
 * an open route stays at full strength and the others fade, as on the Live map. One place for it (studioLiveVehicles guard).
 * CIV-5994 (Ryan: "INSIDE SRTUDIO LIVE I CANT SEE INDIVUDAL BUSES but in norma llive i can"): a click on a vehicle opens it, through
 * main Live's own map overlay (useLiveMapOverlay). `rows`: the agency's figures rows, whose keys name the page's routes.
 */
export function useStudioLiveVehicles(slug: string, route: string | null, setRoute: (r: string | null) => void, rows: RouteRows): StudioLiveVehicles {
  const { vehiclesBySlug, degradedBySlug, errorBySlug, nextPollAt } = useLiveFeeds(true, [slug], slug);
  const feedError = errorBySlug[slug] ?? null;
  // CIV-5999 (Ryan: "i literally asked for these both to be brought up to parity"): the feed's status, in main Live's button and list.
  const { agencies } = useAgencies();
  const slugs = useMemo(() => [slug], [slug]);
  useStatusFeeds(true, agencies, slugs, vehiclesBySlug, errorBySlug);
  const status = useLiveStatusList(true, !!feedError && !vehiclesBySlug[slug]?.length, nextPollAt);
  const geo = useAgencyGeo(slug);
  // The page's route is the figures' key (Viva Blue's "601"); vehicles and shapes go by the number riders know ("blue").
  const row = route ? findLiveRouteRow(rows, route) : null;
  const shortName = row ? liveRouteNumber(row) : route;
  const polled = vehiclesBySlug[slug] ?? NO_VEHICLES;
  const answered = !!vehiclesBySlug[slug] || !!feedError, down = !!degradedBySlug[slug] || !!feedError;
  const feed = useMemo(() => ({ vehicles: polled, answered, down, error: feedError }), [polled, answered, down, feedError]);
  // CIV-6048: every vehicle out, on any route, as main Live draws and lists them: the map's filters keep to the lines (CIV-5794).
  const vehicles = useMemo(() => resolveLiveVehicles(polled, geo), [polled, geo]);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const [opened, setOpened] = useState<{ slug: string; routeShortName: string; id: string; from: VehicleCardFrom } | null>(null);
  const [vehiclePick, setVehiclePick] = useState<string[] | null>(null);
  const [vehicleFly, setVehicleFly] = useState<VehicleFly | null>(null);
  const [stopFly, setStopFly] = useState<VehicleFly | null>(null);
  const [focusedVehicle, setFocusedVehicle] = useState<FocusedVehicle | null>(null);
  const [focusIds, setFocusIds] = useState<string | null>(null);
  // Read through a ref, so opening a vehicle keeps one identity (the map overlay holds on to it between polls).
  const page = useRef({ slug, shortName, setRoute, rows });
  page.current = { slug, shortName, setRoute, rows };
  const openVehicle = useCallback((v: LiveVehicle) => {
    const now = page.current;
    const here = now.shortName === v.routeShortName;
    setVehiclePick(null);
    if (!here) now.setRoute(findLiveRouteRow(now.rows, v.routeShortName)?.route ?? v.routeShortName);
    setOpened({ slug: now.slug, routeShortName: v.routeShortName, id: v.id, from: here ? 'route' : 'map' });
    setVehicleFly({ lat: v.lat, lon: v.lon, ts: Date.now() });
    setFocusedVehicle({ id: v.id, lat: v.lat, lon: v.lon, ts: Date.now() });
  }, []);
  // The open destination belongs to its route: another route, or none, closes it; a vehicle's card keeps it for the way back.
  const [openedRow, setRow] = useState<{ route: string; key: string } | null>(null);
  const openRow = openedRow && openedRow.route === route ? openedRow.key : null;
  const setOpenRow = useCallback((key: string | null) => setRow(key != null && route ? { route, key } : null), [route]);
  const closeVehicle = useCallback(() => { setOpened(null); setFocusedVehicle(null); }, []);
  // A vehicle's card belongs to its route: leaving the route (Back, an empty-map click, the search) closes it.
  const card = opened && opened.slug === slug && opened.routeShortName === shortName && vehicles.some(v => v.id === opened.id) ? opened : null;
  useEffect(() => { if (!route) { closeVehicle(); setRow(null); } setVehiclePick(null); }, [slug, route, closeVehicle]);
  const pickVehicles = useMemo(() => (vehiclePick ?? []).flatMap(id => vehicles.find(v => v.id === id) ?? []), [vehiclePick, vehicles]);

  const listOpen = useRef(false);
  listOpen.current = pickVehicles.length > 1;
  // The status list closes on the press itself (useLiveStatusList), before the map's click, so whether it was open is read as the press starts.
  const statusOpen = useRef(false), statusOpenAtPress = useRef(false);
  statusOpen.current = status.liveListOpen;
  useEffect(() => {
    const onPress = (e: PointerEvent) => { statusOpenAtPress.current = statusOpen.current && !isInCardLayer(e.target); };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, []);
  const closeLists = useCallback(() => {
    const was = listOpen.current || statusOpenAtPress.current;
    statusOpenAtPress.current = false;
    setVehiclePick(null);
    return was;
  }, []);

  // CIV-6003: Follow, as on main Live's card.
  const { followVehicle, endFollow, toggleFollow } = useFollowVehicle(card ? { id: card.id, agencySlug: slug } : null);
  // A stop fly ends Follow in the same breath, or Follow's next update eases the map straight back to the vehicle.
  const flyToStop = useCallback((lonLat: [number, number]) => { endFollow(); setStopFly({ lat: lonLat[1], lon: lonLat[0], ts: Date.now() }); }, [endFollow]);

  // CIV-6002: the open vehicle and destination in the address, as main Live's link, so a shared link reopens them.
  const onRoute = useMemo(() => { const vs = shortName ? vehicles.filter(v => v.routeShortName === shortName) : []; return vs.length ? { vehicles: vs } : null; }, [vehicles, shortName]);
  useLiveViewUrl({
    active: true, cardVehicleId: card?.id ?? null, selectedDirection: openRow, selectedGroup: onRoute,
    onRestore: (vehicle, group) => { if (vehicle) openVehicle(vehicle); if (group) setOpenRow(group); },
  });

  const routeFeature = useCallback((_slug: string, name: string) => (geo ? routeFeatureForShortName(geo.features, name) : undefined), [geo]);
  const { modeWordFor, vehicleNounFor } = useSelectedRouteInfo(null, routeFeature);

  // CIV-5990: the open route in the map's own key form, as Live passes it, so the other routes' lines fade with their vehicles.
  const mapRouteKey = useMemo(() => (shortName ? liveRouteKeyNow(slug, geo, shortName) : null), [slug, geo, shortName]);
  const focus = useMemo<MapFocus | null>(() => (shortName ? { agencySlug: slug, routeShortName: shortName, ids: focusIds != null ? focusIds.split(',').filter(Boolean) : null } : null), [slug, shortName, focusIds]);
  const { setOverlay } = useLiveVehiclesMapOverlay();
  // CIV-6107: the page's gaps-now answer while its Frequency view shows Now, for the lines under its own (Live.tsx sets it).
  const [lineGaps, setLineGaps] = useState<NetworkGapsNow | null>(null);
  const gapsByAgency = useMemo(() => (lineGaps ? { [slug]: lineGaps } : undefined), [lineGaps, slug]);
  // CIV-6094: with a mode picked the map shows what the list under the pill shows. `vehicles` itself stays whole: the pills count from it.
  const [modeRoutes, setModeRoutes] = useState<ReadonlySet<string> | null>(null);
  const onlyRoutes = useMemo(() => (modeRoutes && !shortName ? { agencySlug: slug, names: [...modeRoutes].sort() } : null), [modeRoutes, shortName, slug]);
  const mapVehicles = useMemo(() => (onlyRoutes ? vehicles.filter(v => onlyRoutes.names.includes(v.routeShortName)) : vehicles), [vehicles, onlyRoutes]);
  useLiveMapOverlay({ active: true, onlyRoutes, allVehicles: mapVehicles, focusedVehicle, vehicleFly, stopFly, cardVehicleId: card?.id ?? null, mapRouteKey, focus, focusArea: null, cardRef, setOverlay, openVehicleCard: openVehicle, setVehiclePick, followVehicle, onFollowEnd: endFollow, gapsByAgency });
  useEffect(() => () => setOverlay(null), [setOverlay]);
  return {
    vehicles, answered, feedError, cardRef, closeLists, status, setLineGaps, setModeRoutes,
    buses: { feed, card, following: followVehicle != null, toggleFollow, openVehicle, flyToStop, endFollow, closeVehicle, setFocusIds, openRow, setOpenRow, pickVehicles, modeWordFor, vehicleNounFor },
  };
}
