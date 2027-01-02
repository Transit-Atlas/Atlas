import { publishedRouteNumber } from '../shared/publishedRouteNumber.js';
import type { GtfsData } from '../types/gtfs';
import type { CorrectionNotice } from '../shared/correctionNotices.js';
import { destinationOnStopSigns, isNonPassengerHeadsign } from '../shared/nonPassengerHeadsign.js';
import { readStopTimes } from './stopTimesView.js';

/**
 * A config's `agencyId`: which agency_ids it takes out of a multi-agency feed. One id or a list keeps those agencies;
 * `{ "exclude": [...] }` keeps every agency but those (CIV-3712: Guadalajara's feed also carries Puerto Vallarta,
 * Lagos de Moreno and Tepatitlán). Every reader of the field matches through agencyIdMatches.
 */
export type AgencyIdPick = string | readonly string[] | { readonly exclude: readonly string[] };

function isExcludePick(pick: AgencyIdPick): pick is { readonly exclude: readonly string[] } {
  return typeof pick === 'object' && !Array.isArray(pick);
}

/** Whether a feed agency_id is one the pick keeps. */
export function agencyIdMatches(pick: AgencyIdPick, agencyId: string): boolean {
  if (typeof pick === 'string') return agencyId === pick;
  if (isExcludePick(pick)) return !pick.exclude.includes(agencyId);
  return pick.includes(agencyId);
}

/** The pick read from an untyped config value; undefined when it isn't a valid pick. */
export function agencyIdPickFrom(value: unknown): AgencyIdPick | undefined {
  const isIdList = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(id => typeof id === 'string' && id !== '');
  if (typeof value === 'string' && value !== '') return value;
  if (isIdList(value)) return value;
  if (value && typeof value === 'object' && isIdList((value as { exclude?: unknown }).exclude)) return { exclude: (value as { exclude: string[] }).exclude };
  return undefined;
}

/** The pick in words, for the status line. */
export function agencyIdPickLabel(pick: AgencyIdPick): string {
  if (typeof pick === 'string') return `kept agency_id=${pick}`;
  if (isExcludePick(pick)) return `dropped agency_id ${pick.exclude.join(', ')}`;
  return `kept agency_id ${pick.join(', ')}`;
}

/**
 * Keep only the routes of the agencies the pick keeps inside a multi-agency feed. GTFS lets a feed with one agency
 * leave agency_id blank (agency.txt and routes.txt): a route with no agency_id is then that agency's, and a sole
 * agency with no agency_id of its own is kept whatever the pick (the feed has nothing else to filter out). CIV-1580:
 * HART's feeds before 2023 have no agency_id, so the configured filter (agency_id 1) kept nothing.
 */
export function filterGtfsByAgencyId(gtfs: GtfsData, pick: AgencyIdPick): GtfsData {
  const agencies = gtfs.agencies ?? [];
  const soleAgencyId = agencies.length === 1 ? String(agencies[0].agency_id ?? '') : null;
  const keeps = (agencyId: string | null | undefined): boolean => {
    const own = String(agencyId ?? '') || soleAgencyId;
    if (own === null) return false; // no agency_id in a feed with several agencies: nobody's
    if (own === '') return true; // the sole agency has no id: nothing to filter out
    return agencyIdMatches(pick, own);
  };
  const routes = (gtfs.routes ?? []).filter(r => keeps(r.agency_id));
  const routeIds = new Set(routes.map(r => r.route_id));
  const trips = (gtfs.trips ?? []).filter(t => routeIds.has(t.route_id));
  const tripIds = new Set(trips.map(t => t.trip_id));
  const shapeIds = new Set(trips.map(t => t.shape_id).filter((id): id is string => !!id));
  const serviceIds = new Set(trips.map(t => t.service_id));

  return {
    ...gtfs,
    agencies: agencies.filter(a => keeps(a.agency_id)),
    routes,
    trips,
    stopTimes: (gtfs.stopTimes ?? []).filter(st => tripIds.has(st.trip_id)),
    shapes: (gtfs.shapes ?? []).filter(s => shapeIds.has(s.id)),
    frequencies: (gtfs.frequencies ?? []).filter(f => tripIds.has(f.trip_id)),
    calendarDates: (gtfs.calendarDates ?? []).filter(cd => serviceIds.has(cd.service_id)),
    calendar: (gtfs.calendar ?? []).filter(c => serviceIds.has(c.service_id)),
    fareAttributes: (gtfs.fareAttributes ?? []).filter(f => !f.agency_id || agencyIdMatches(pick, f.agency_id)),
    fareRules: (gtfs.fareRules ?? []).filter(r => !r.route_id || routeIds.has(r.route_id)),
  };
}

/** Keep only one named agency from a multi-agency GTFS feed and its dependencies. */
export function filterGtfsByAgencyName(gtfs: GtfsData, agencyName: string): GtfsData {
  const wanted = agencyName.trim().toLowerCase();
  const agencyIds = new Set(
    (gtfs.agencies ?? [])
      .filter(a => a.agency_name.trim().toLowerCase() === wanted)
      .map(a => a.agency_id)
      .filter((id): id is string => !!id),
  );
  if (agencyIds.size === 0) {
    throw new Error(`GTFS agency not found: ${agencyName}`);
  }

  const routes = (gtfs.routes ?? []).filter(route => route.agency_id && agencyIds.has(route.agency_id));
  const routeIds = new Set(routes.map(route => route.route_id));
  const trips = (gtfs.trips ?? []).filter(trip => routeIds.has(trip.route_id));
  const tripIds = new Set(trips.map(trip => trip.trip_id));
  const serviceIds = new Set(trips.map(trip => trip.service_id));
  const shapeIds = new Set(trips.map(trip => trip.shape_id).filter((id): id is string => !!id));
  const stopTimes = (gtfs.stopTimes ?? []).filter(stopTime => tripIds.has(stopTime.trip_id));
  const stopIds = new Set(stopTimes.map(stopTime => stopTime.stop_id));

  return {
    ...gtfs,
    agencies: (gtfs.agencies ?? []).filter(agency => agencyIds.has(agency.agency_id ?? '')),
    routes,
    trips,
    stopTimes,
    stops: (gtfs.stops ?? []).filter(stop => stopIds.has(stop.stop_id)),
    shapes: (gtfs.shapes ?? []).filter(shape => shapeIds.has(shape.id)),
    frequencies: (gtfs.frequencies ?? []).filter(frequency => tripIds.has(frequency.trip_id)),
    calendar: (gtfs.calendar ?? []).filter(calendar => serviceIds.has(calendar.service_id)),
    calendarDates: (gtfs.calendarDates ?? []).filter(date => serviceIds.has(date.service_id)),
    fareAttributes: (gtfs.fareAttributes ?? []).filter(fare => !fare.agency_id || agencyIds.has(fare.agency_id)),
    fareRules: (gtfs.fareRules ?? []).filter(rule => !rule.route_id || routeIds.has(rule.route_id)),
  };
}

/** Remove specific routes by short name (and their trips/shapes/stop_times/calendar_dates). */
/**
 * CIV-5450: keep only the routes with these short names (History's own pass over the routes the map excludes, so a
 * flagged agency's new History period keeps them). Every other route goes, as filterGtfsByExcludedShortNames drops them.
 */
export function filterGtfsToShortNames(gtfs: GtfsData, onlyShortNames: readonly string[]): GtfsData {
  const keep = new Set(onlyShortNames);
  const others = [...new Set((gtfs.routes ?? []).map(r => r.route_short_name ?? '').filter(n => !keep.has(n)))];
  return others.length ? filterGtfsByExcludedShortNames(gtfs, others) : gtfs;
}

export function filterGtfsByExcludedShortNames(gtfs: GtfsData, excludeShortNames: string[]): GtfsData {
  const excluded = new Set(excludeShortNames);
  const routeIds = new Set(
    (gtfs.routes ?? [])
      .filter(r => excluded.has(publishedRouteNumber(r)))
      .map(r => r.route_id),
  );
  if (routeIds.size === 0) return gtfs;
  const trips = (gtfs.trips ?? []).filter(t => !routeIds.has(t.route_id));
  const tripIds = new Set(trips.map(t => t.trip_id));
  const keptShapeIds = new Set(trips.map(t => t.shape_id).filter((id): id is string => !!id));
  const keptServiceIds = new Set(trips.map(t => t.service_id));
  return {
    ...gtfs,
    routes: (gtfs.routes ?? []).filter(r => !routeIds.has(r.route_id)),
    trips,
    stopTimes: (gtfs.stopTimes ?? []).filter(st => tripIds.has(st.trip_id)),
    shapes: (gtfs.shapes ?? []).filter(s => keptShapeIds.has(s.id)),
    frequencies: (gtfs.frequencies ?? []).filter(f => tripIds.has(f.trip_id)),
    calendarDates: (gtfs.calendarDates ?? []).filter(cd => keptServiceIds.has(cd.service_id)),
    calendar: (gtfs.calendar ?? []).filter(c => keptServiceIds.has(c.service_id)),
  };
}

/** How excludeTripHeadsigns compares a headsign: the whole text, trimmed, any case. */
const headsignKey = (headsign: string | undefined | null) => (headsign ?? '').trim().toLowerCase();

/**
 * CIV-6742: trips headed "not in service" whose own stops name a real destination carry passengers (Kingston 2 to the VIA
 * station), so they take that destination as their headsign and are kept like any other trip.
 */
export function nameTripsFromStopSigns(gtfs: GtfsData): { gtfs: GtfsData; named: number } {
  const marked = (gtfs.trips ?? []).filter(trip => isNonPassengerHeadsign(trip.trip_headsign));
  if (!marked.length) return { gtfs, named: 0 };
  const signs = new Map<string, (string | undefined)[]>(marked.map(trip => [trip.trip_id, []]));
  for (const st of readStopTimes(gtfs)) signs.get(st.trip_id)?.push(st.stop_headsign);
  const names = new Map<string, string>();
  for (const [id, onStops] of signs) {
    const name = destinationOnStopSigns(onStops);
    if (name) names.set(id, name);
  }
  if (!names.size) return { gtfs, named: 0 };
  return { gtfs: { ...gtfs, trips: gtfs.trips!.map(trip => (names.has(trip.trip_id) ? { ...trip, trip_headsign: names.get(trip.trip_id)! } : trip)) }, named: names.size };
}

/**
 * Remove trips that are not passenger service: every agency's trips whose headsign says "not in service" or "out of service"
 * (CIV-4946), plus any headsign the agency's excludeTripHeadsigns lists (whole text, any case). nameTripsFromStopSigns runs
 * first, so a trip that carries passengers no longer has such a headsign here.
 */
export function filterGtfsByExcludedTripHeadsigns(gtfs: GtfsData, excludedHeadsigns: readonly string[] = []): GtfsData {
  const excluded = new Set(excludedHeadsigns.map(headsignKey));
  const excludedTripIds = new Set(
    (gtfs.trips ?? [])
      .filter(trip => isNonPassengerHeadsign(trip.trip_headsign) || excluded.has(headsignKey(trip.trip_headsign)))
      .map(trip => trip.trip_id),
  );
  if (excludedTripIds.size === 0) return gtfs;

  const trips = (gtfs.trips ?? []).filter(trip => !excludedTripIds.has(trip.trip_id));
  const keptTripIds = new Set(trips.map(trip => trip.trip_id));
  const keptShapeIds = new Set(trips.map(trip => trip.shape_id).filter((id): id is string => !!id));
  const keptServiceIds = new Set(trips.map(trip => trip.service_id));

  return {
    ...gtfs,
    trips,
    stopTimes: (gtfs.stopTimes ?? []).filter(st => keptTripIds.has(st.trip_id)),
    shapes: (gtfs.shapes ?? []).filter(shape => keptShapeIds.has(shape.id)),
    frequencies: (gtfs.frequencies ?? []).filter(freq => keptTripIds.has(freq.trip_id)),
    calendarDates: (gtfs.calendarDates ?? []).filter(date => keptServiceIds.has(date.service_id)),
    calendar: (gtfs.calendar ?? []).filter(service => keptServiceIds.has(service.service_id)),
  };
}

/** Keep only routes (and their trips/shapes/stop_times) matching the given GTFS route_type values. */
export function filterGtfsByRouteTypes(gtfs: GtfsData, routeTypes: number[]): GtfsData {
  const allowed = new Set(routeTypes.map(String));
  const routeIds = new Set(
    (gtfs.routes ?? [])
      .filter(r => allowed.has(String(r.route_type)))
      .map(r => r.route_id),
  );
  const trips = (gtfs.trips ?? []).filter(t => routeIds.has(t.route_id));
  const tripIds = new Set(trips.map(t => t.trip_id));
  const shapeIds = new Set(trips.map(t => t.shape_id).filter((id): id is string => !!id));

  return {
    ...gtfs,
    routes: (gtfs.routes ?? []).filter(r => routeIds.has(r.route_id)),
    trips,
    stopTimes: (gtfs.stopTimes ?? []).filter(st => tripIds.has(st.trip_id)),
    shapes: (gtfs.shapes ?? []).filter(s => shapeIds.has(s.id)),
    frequencies: (gtfs.frequencies ?? []).filter(f => tripIds.has(f.trip_id)),
  };
}

/**
 * CIV-4766 (Atlas-Internal#1477): the routes an "excludedNonRevenueTrips" correction notice names that lose no trip to
 * excludeTripHeadsigns in this feed, by the short name or route_id the notice lists. Their card says "We removed trips
 * marked Not in Service" when nothing was removed (NORTA 12 after a feed change). For a warning only; nothing changes.
 */
export function staleNonRevenueNoticeRoutes(gtfs: GtfsData, excludedHeadsigns: readonly string[] = [], notices: readonly CorrectionNotice[] = []): string[] {
  const named = notices.filter(n => n.type === 'excludedNonRevenueTrips');
  if (!named.length) return [];
  const excluded = new Set(excludedHeadsigns.map(headsignKey));
  const routesWithExcluded = new Set((gtfs.trips ?? []).filter(trip => isNonPassengerHeadsign(trip.trip_headsign) || excluded.has(headsignKey(trip.trip_headsign))).map(trip => trip.route_id));
  const corrected = (gtfs.routes ?? []).filter(route => routesWithExcluded.has(route.route_id));
  const stale = new Set<string>();
  for (const notice of named) {
    for (const name of notice.routeShortNames ?? []) if (!corrected.some(r => r.route_short_name === name)) stale.add(name);
    for (const id of notice.routeIds ?? []) if (!corrected.some(r => r.route_id === id)) stale.add(id);
  }
  return [...stale];
}

