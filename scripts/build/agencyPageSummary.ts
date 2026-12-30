/** CIV-5667: one agency's page numbers from its release route file, for the agency-page build (build-agency-page-summaries.ts). */
import { effectiveMode } from '../../shared/modes';
import { isRouteFeature } from '../../shared/routeGeometry';
import { routeGroupKey } from '../../shared/routeGroupKey';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { withListAgency } from '../../shared/listsKeptAsMain';
import { routeReading } from '../../shared/routeReading';
import { hourlyHeadways, type WithHours } from '../../shared/routeReadingFields';
import type { RouteProperties as ShapeProperties } from '../../shared/routeProperties';
import type { AgencyPageRoute, AgencyPageSummary } from '../../shared/agencyPages';
import { compareRouteNumber } from '../../shared/sortCompare';
import { areasForStops, type AreaBoundaries } from '../../shared/areaBoundaries';
import { routeRunDays } from '../../shared/rules/days';
import { ATTACHED_ON_DEMAND_SERVICES } from '../../shared/onDemand/onDemandRegistry';
import { onDemandZonesInEffect } from '../../shared/onDemandAvailability';
import { isoDate } from '../../shared/dateText';
import { agencyTodayYmd } from '../../shared/feedAvailability';
import type { Feature } from './agencyPageRelease';

/** Whether any of the agency's on-demand zones is in effect today. */
function hasOnDemandRunning(slug: string, todayYmd: string = agencyTodayYmd({})): boolean {
  const service = ATTACHED_ON_DEMAND_SERVICES[slug];
  return !!service && onDemandZonesInEffect(service, isoDate(todayYmd)!).features.length > 0;
}

export function agencyPageSummary(
  features: Feature[],
  slug: string,
  lastRefreshedAt: string | null,
  /** CIV-274: each route is tagged with the paged areas where enough of its stops are. */
  boundaries?: AreaBoundaries,
  /** #1283: and with the states and provinces, by the same rule. */
  regionBoundaries?: AreaBoundaries,
  /** CIV-6177: the route file's resumingRoutes: with no routes on any day and no on-demand zone running, the earliest is the day service is back. */
  resumingRoutes: Record<string, string> = {},
  todayYmd?: string,
): Pick<AgencyPageSummary, 'routeCount' | 'routes' | 'span' | 'lastRefreshedAt' | 'sat' | 'sun' | 'resumesOn'> {
  // CIV-7924: a route with no line to draw (Kansas City's 11, Pittsburgh's inclines) runs like any other. Where a route has
  // lines, its undrawn rows stay out, as before.
  const keyOf = (f: Feature) => routeGroupKey(f.properties.routeShortName, f.properties.routeId);
  const weekday = features.filter(f => isRouteFeature(f) && f.properties.day === 'Weekday');
  const drawn = new Set(weekday.filter(f => f.geometry?.type === 'LineString').map(keyOf));
  const lines = weekday.filter(f => f.geometry?.type === 'LineString' || !drawn.has(keyOf(f)));
  normalizeRouteFilterFeatures(lines);
  const routes = new Map<string, AgencyPageRoute>();
  let first = Infinity;
  let last = -Infinity;
  // Per route: its direction/branch rows, so the numbers come from the shared list rule (routeListDisplay:
  // the map's number, the slower direction's; "limited" when it runs but has no trustworthy cadence).
  const rows = new Map<string, ShapeProperties[]>();
  const keyOfRouteId = new Map<string, string>();
  for (const f of lines) {
    const p = f.properties;
    const key = keyOf(f);
    if (p.routeId != null) keyOfRouteId.set(String(p.routeId), key);
    const shortName = typeof p.routeShortName === 'string' ? p.routeShortName.trim() : '';
    const longName = typeof p.routeLongName === 'string' && p.routeLongName.trim() ? p.routeLongName.trim() : null;
    const prev = routes.get(key);
    routes.set(key, {
      name: prev?.name ?? (shortName || longName || String(p.routeId ?? '')),
      shortName: prev?.shortName ?? shortName,
      longName: prev?.longName ?? longName,
      mode: prev?.mode ?? effectiveMode({ routeType: p.routeType as number, routeLongName: longName, routeShortName: shortName, agencySlug: slug, bookingRequired: p.bookingRequired === true }),
      midday: null, am: null, pm: null, evening: null, overnight: null,
    });
    (rows.get(key) ?? rows.set(key, []).get(key)!).push(withListAgency(p as unknown as ShapeProperties, slug));
    const hours = hourlyHeadways(p as WithHours) as Record<string, number | null> | undefined;
    for (const [h, v] of Object.entries(hours ?? {})) {
      if (v == null) continue;
      first = Math.min(first, Number(h));
      last = Math.max(last, Number(h));
    }
  }
  for (const [key, r] of routes) {
    const ps = rows.get(key)!;
    const cols = [['midday', 'midday'], ['am', 'amPeak'], ['pm', 'pmPeak'], ['evening', 'evening'], ['overnight', 'overnight']] as const;
    const limited: NonNullable<AgencyPageRoute['limited']> = [];
    const noRegular: NonNullable<AgencyPageRoute['noRegular']> = [];
    const fewTrips: NonNullable<AgencyPageRoute['fewTrips']> = [];
    const shared: NonNullable<AgencyPageRoute['shared']> = {};
    const edge: NonNullable<AgencyPageRoute['edge']> = {};
    const text: NonNullable<AgencyPageRoute['text']> = {};
    for (const [col, period] of cols) {
      // The agency pages' bands and summaries read the filter's number (CIV-1447 left them on it; the lists read the card).
      // CIV-2953: the route's one reading (shared/routeReading.ts).
      const reading = routeReading(ps, period);
      const d = reading.filterDisplay;
      r[col] = d.headway;
      if (d.limited) limited.push(col);
      if (d.noRegular) noRegular.push(col);
      if (d.tripsOnly) fewTrips.push(col);
      if (d.sharedHeadway != null) shared[col] = d.sharedHeadway;
      if (d.edge) edge[col] = d.edge;
      // CIV-1300: the page reads what the map's lists read (the route card), where that differs from the filter's number.
      const shown = reading.text(true);
      if (shown != null && shown !== reading.filterText(true)) text[col] = shown;
    }
    if (limited.length) r.limited = limited;
    // CIV-6757: the days a part-week route runs, as the route card names them; its numbers above are unchanged.
    const runDays = routeRunDays(ps);
    if (runDays) r.runDays = runDays;
    if (noRegular.length) r.noRegular = noRegular;
    if (fewTrips.length) r.fewTrips = fewTrips;
    if (Object.keys(shared).length) r.shared = shared;
    if (Object.keys(edge).length) r.edge = edge;
    if (Object.keys(text).length) r.text = text;
  }
  if (boundaries || regionBoundaries) {
    // A route's stops: the stop points that list it, over every direction and branch it runs on weekdays.
    const stopsOf = new Map<string, Array<[number, number]>>();
    for (const f of features) {
      if (f.geometry?.type !== 'Point') continue;
      const c = (f.geometry as unknown as { coordinates?: [number, number] }).coordinates;
      if (!Array.isArray(c) || c.length < 2) continue;
      const keys = new Set(((f.properties.routeIds as string[] | undefined) ?? []).map(id => keyOfRouteId.get(String(id))).filter((k): k is string => !!k));
      for (const k of keys) (stopsOf.get(k) ?? stopsOf.set(k, []).get(k)!).push([c[0], c[1]]);
    }
    for (const [key, r] of routes) {
      if (boundaries) r.areas = areasForStops(stopsOf.get(key) ?? [], boundaries);
      if (regionBoundaries) r.regions = areasForStops(stopsOf.get(key) ?? [], regionBoundaries);
    }
  }
  const hasDay = (day: string) => features.some(f => isRouteFeature(f) && f.properties.day === day
    && Object.values((hourlyHeadways(f.properties as WithHours) as Record<string, number | null> | undefined) ?? {}).some(v => v != null));
  const list = [...routes.values()].sort((a, b) => compareRouteNumber(a.name, b.name, a.longName, b.longName));
  const stopped = !features.some(isRouteFeature) && !hasOnDemandRunning(slug, todayYmd);
  const resumesOn = stopped ? Object.values(resumingRoutes).sort()[0] : undefined;
  return {
    routeCount: list.length,
    routes: list,
    ...(resumesOn ? { resumesOn } : {}),
    span: Number.isFinite(first) ? { first, last } : null,
    lastRefreshedAt,
    sat: hasDay('Saturday'),
    sun: hasDay('Sunday'),
  };
}
