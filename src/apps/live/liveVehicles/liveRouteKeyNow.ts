import { routeKeyForShortName } from '../../../../shared/routeKey';
import { liveAgencyDayHour } from '../../../../shared/liveScheduledHeadway';

/**
 * CIV-5589: the picked Live route in the map's own key form, on the agency's day now (liveAgencyDayHour), or null without
 * its layer or a route name. Live's vehicles page, route card and selected-route notes read it the same way.
 */
export function liveRouteKeyNow(slug: string, fc: GeoJSON.FeatureCollection | undefined, routeShortName: string | undefined): string | null {
  return fc && routeShortName ? routeKeyForShortName(slug, fc.features, routeShortName, liveAgencyDayHour(slug).day) : null;
}
