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
