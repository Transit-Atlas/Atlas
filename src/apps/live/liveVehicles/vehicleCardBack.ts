import { LIVE_TAB_LABEL } from '../../../../shared/noticeCopy';

/** Where a Live vehicle card was opened: from its route's card (a bus row, or a bus on the map while that card was open), or the map. */
export type VehicleCardFrom = 'route' | 'map';

/**
 * CIV-5302 (#1660, Ryan: "clicking back to live brings me to the wrong screen"): the Live vehicle card's back link returns to
 * the screen it was opened from. From the route card: that card, as it was (keepRoute), named by the route. From the map:
 * Live's list, or in Studio the agency's page (`home`, CIV-5994).
 */
export function vehicleCardBack(from: VehicleCardFrom, routeName: string, home: string = LIVE_TAB_LABEL): { label: string; keepRoute: boolean } {
  return from === 'route' && routeName.trim() ? { label: routeName, keepRoute: true } : { label: home, keepRoute: false };
}

/**
 * CIV-6304 step 4: opening a vehicle's card, one rule for Live and Studio's Live. A card opened while its own route's card
 * is open comes from the route; any other comes from the map. Either way the map frames the vehicle beside the card (the fly)
 * and rings it (the focus), both stamped with the same time.
 */
export function vehicleCardOpening(v: { id: string; lat: number; lon: number }, onOpenRoute: boolean, ts: number = Date.now()) {
  return {
    from: (onOpenRoute ? 'route' : 'map') as VehicleCardFrom,
    fly: { lat: v.lat, lon: v.lon, ts },
    focus: { id: v.id, lat: v.lat, lon: v.lon, ts },
  };
}
