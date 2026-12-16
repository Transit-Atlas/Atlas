import type { AgencyLayers } from '../../../hooks/useAgencyData';
import type { TimePeriod, ShapeProperties } from '../../../hooks/useIntervalStats';
import { passesRouteFilter } from '../../../hooks/useIntervalStats';
import { routeReading } from '../../../../shared/routeReading';
import type { RouteListDisplay } from '../../../../shared/effectiveHeadway';
import { countOf } from '../../../../shared/overflowText';
import { buildRouteFacts, type RouteLabel } from '../../../../shared/routeFacts';
import { buildRouteModeFilters, routeMatchesModeFilter, type RouteModeFilter, type RouteModeFilterKey, type RouteModeFilterRoute } from '../../../utils/routeModeFilters';
import { compareHeadwayThenNumber } from '../../../utils/sortCompare';

/** CIV-5212: the list reading's fields (headway, limited, noRegular, the shared-stretch range, the dot's colour number and
 * the edge words) come from RouteListDisplay, which routeReading's `list` fills for each row. */
export interface RouteRow extends Pick<RouteListDisplay, 'headway' | 'limited' | 'noRegular' | 'sharedHeadway' | 'wideRange' | 'colorHeadway' | 'edgeText'> {
  routeId: string;
  agencySlug: string;
  shortName: string;
  /** What the row shows (route facts' label, CIV-984): never built from shortName, which is the route's identity. */
  label: RouteLabel;
  longName: string | null;
  tier: string | null;
  routeType: number;
  bookingRequired?: boolean;
  busSubType: string | undefined;
  matchesFilter: boolean;
}

export interface AgencyListFilters {
  maxHeadway: number;
  selectedModes: Set<number>;
  hideSpan: boolean;
  hideLimitedService: boolean;
}

/** Every route: a page with no frequency or mode filters of the map's own. */
export const NO_LIST_FILTERS: AgencyListFilters = { maxHeadway: Infinity, selectedModes: new Set<number>(), hideSpan: false, hideLimitedService: false };

export function getRoutes(
  layers: AgencyLayers,
  slug: string,
  day: string,
  period: TimePeriod,
  filters: AgencyListFilters,
): RouteRow[] {
  const fc = layers[slug];
  if (!fc) return [];

  const agencyFilters = {
    maxHeadway: filters.maxHeadway,
    agencies: new Set([slug]),
    modes: filters.selectedModes,
    day,
    period,
    hideSpan: filters.hideSpan,
    hideLimitedService: filters.hideLimitedService,
    livePollingOnly: false,
    showCorridorBand: false,
    selectedRoute: null,
  };

  // Group all direction/branch features by short name first, then take the same
  // list display metric used by Recent/Suggested (#181/#198) so the agency list
  // never picks a lone feature's filter-oriented field (#180).
  // CIV-5212: a row's own fields (RouteRow without the list reading, which is read per row below), with its patterns.
  type Acc = Omit<RouteRow, keyof RouteListDisplay | 'bookingRequired'> & { props: ShapeProperties[]; bookingRequired: boolean };
  const byShort = new Map<string, Acc>();

  for (const f of fc.features) {
    const p = f.properties as ShapeProperties;
    const facts = p.routeId ? buildRouteFacts(p, slug) : null;
    if (!facts || (p as { stopId?: string }).stopId) continue;
    if (p.day && p.day !== day) continue;

    const key = facts.shortName;
    const matchesFilter = passesRouteFilter(p, slug, agencyFilters, null);
    const existing = byShort.get(key);
    if (!existing) {
      byShort.set(key, {
        props: [p],
        routeId: facts.routeId,
        agencySlug: facts.agencySlug,
        shortName: facts.shortName,
        label: facts.label,
        longName: facts.longName,
        tier: facts.tier,
        routeType: typeof p.routeType === 'number' ? p.routeType : 3,
        bookingRequired: p.bookingRequired === true,
        busSubType: p.busSubType ?? undefined,
        matchesFilter,
      });
    } else {
      existing.props.push(p);
      // Any direction matching the filter keeps the route in the matching bucket.
      if (matchesFilter) existing.matchesFilter = true;
    }
  }

  return [...byShort.values()]
    .map((row): RouteRow => ({
      routeId: row.routeId,
      agencySlug: row.agencySlug,
      shortName: row.shortName,
      label: row.label,
      longName: row.longName,
      ...routeReading(row.props, period).list,
      tier: row.tier,
      routeType: row.routeType,
      bookingRequired: row.bookingRequired,
      busSubType: row.busSubType,
      matchesFilter: row.matchesFilter,
    }))
    .sort(compareHeadwayThenNumber);
}

/** "15 routes". No count of routes that match the filters (CIV-1785): the "N routes outside your filters" note says it. */
export function buildHeaderSummary(routes: RouteRow[]): string {
  return countOf(routes.length, 'route');
}


/** A route row as the shared mode-chip builder reads it (CIV-408 item 15). */
function modeFilterRoute(route: RouteRow): RouteModeFilterRoute {
  return { routeType: route.routeType, routeLongName: route.longName, routeShortName: route.shortName, agencySlug: route.agencySlug, busSubType: route.busSubType, bookingRequired: route.bookingRequired };
}

export type AgencyRouteFilterKey = RouteModeFilterKey;
export type AgencyRouteFilter = RouteModeFilter;

export function buildAgencyRouteFilters(routes: RouteRow[]): AgencyRouteFilter[] {
  return buildRouteModeFilters(routes.map(modeFilterRoute));
}

export function routeMatchesAgencyFilter(r: RouteRow, filter: AgencyRouteFilterKey): boolean {
  return routeMatchesModeFilter(modeFilterRoute(r), filter);
}

export function buildAgencyRouteBuckets(routes: RouteRow[]): { matching: RouteRow[]; other: RouteRow[] } {
  return {
    matching: routes.filter(route => route.matchesFilter),
    other: routes.filter(route => !route.matchesFilter),
  };
}
