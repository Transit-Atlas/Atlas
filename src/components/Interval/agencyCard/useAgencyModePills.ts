import { useEffect, useMemo, useState } from 'react';
import type { AgencyLayers } from '../../../hooks/useAgencyData';
import type { DayType, TimePeriod } from '../../../hooks/useIntervalStats';
import { DAY_TYPES } from '../../../../shared/rules/days';
import { LIVE_MODE_NO_LIVE_DATA, LIVE_MODE_NO_VEHICLES_IN_VIEW } from '../../../../shared/noticeCopy';
import { pickInForce } from '../../../utils/pickInForce';
import { buildAgencyRouteFilters, getRoutes, routeMatchesAgencyFilter, type AgencyListFilters, type AgencyRouteFilterKey } from './agencyRoutes';

/**
 * CIV-6087 (Ryan: "why does the top of these cards differ so much"): the agency card's mode pills, built one way for every card
 * and Studio page that opens on an agency (the main map's card, Studio Live's, Fleet and Schedules): the pills in the main map's
 * order with its counts, the picked mode, the routes it leaves, and, through `onModeRoutes`, the short names of those routes
 * (null for all) so a page can keep its own map or list to them.
 *
 * `live` (CIV-6094, Studio Live): the pills count only the routes in Live's list; a mode with none keeps its pill, greyed, with why.
 */
export function useAgencyModePills({ layers, slug, day, period, filters, live, onModeRoutes }: {
  layers: AgencyLayers;
  slug: string;
  day: DayType | string;
  period: TimePeriod;
  filters: AgencyListFilters;
  live?: { listed: ReadonlySet<string>; sent: ReadonlySet<string> };
  /** Told the routes of the picked mode, null for all (and when the page goes). Keep it stable. */
  onModeRoutes?: (only: ReadonlySet<string> | null) => void;
}) {
  const { maxHeadway, selectedModes, hideSpan, hideLimitedService } = filters;
  const routes = useMemo(
    () => getRoutes(layers, slug, day, period, { maxHeadway, selectedModes, hideSpan, hideLimitedService }),
    [layers, slug, day, period, maxHeadway, selectedModes, hideSpan, hideLimitedService],
  );
  const listed = live?.listed;
  const sent = live?.sent;
  // CIV-6094 (Ryan picked greyed out over gone): on Live every mode the agency runs keeps its pill in the main map's order,
  // counting only the routes in the list under it; a mode with none of those is greyed, with why. That is every mode on any
  // day, not only today's, so a mode with no service today keeps its greyed pill too. The reason comes from what
  // the feed really sends (`sent`), never from the routes Live asks for: Live asks for every TTC route (CIV-6088), but the TTC
  // sends no subway or light rail, so those read "No live data".
  const routeFilters = useMemo(() => {
    if (!listed) return buildAgencyRouteFilters(routes);
    const everyRoute = [...routes];
    const seen = new Set(routes.map(r => r.shortName));
    for (const otherDay of DAY_TYPES) {
      if (otherDay === day) continue;
      for (const r of getRoutes(layers, slug, otherDay, period, { maxHeadway, selectedModes, hideSpan, hideLimitedService })) {
        if (!seen.has(r.shortName)) { seen.add(r.shortName); everyRoute.push(r); }
      }
    }
    const all = buildAgencyRouteFilters(everyRoute);
    const counts = new Map(buildAgencyRouteFilters(routes.filter(r => listed.has(r.shortName))).map(f => [f.key, f.count] as const));
    return all.map(f => {
      const count = counts.get(f.key) ?? 0;
      if (count > 0) return { ...f, count };
      const hasLive = everyRoute.some(r => routeMatchesAgencyFilter(r, f.key) && sent?.has(r.shortName));
      return { ...f, count, disabled: true, reason: hasLive ? LIVE_MODE_NO_VEHICLES_IN_VIEW : LIVE_MODE_NO_LIVE_DATA };
    });
  }, [routes, listed, sent, slug, layers, day, period, maxHeadway, selectedModes, hideSpan, hideLimitedService]);

  const [pickedFilter, setActiveFilter] = useState<AgencyRouteFilterKey | null>(null);
  // A picked pill that reaches no route here filters nothing: a day or time its mode doesn't run (CIV-7384), or, on Live,
  // none of its vehicles in the list.
  const activeFilter = pickInForce(pickedFilter, key => routeFilters.some(f => f.key === key && f.count > 0));
  // Live's counts move with the vehicles out: clear the pick itself there, so one coming back does not silently pick the
  // mode again (CIV-6094).
  useEffect(() => {
    if (listed && pickedFilter && !activeFilter) setActiveFilter(null);
  }, [listed, pickedFilter, activeFilter]);
  useEffect(() => { setActiveFilter(null); }, [slug]);

  const filteredRoutes = useMemo(() => {
    if (!activeFilter) return routes;
    return routes.filter(r => routeMatchesAgencyFilter(r, activeFilter));
  }, [routes, activeFilter]);

  // Keyed by the names themselves, so a redraw that leaves the same routes tells the page nothing.
  const modeRoutesKey = activeFilter ? JSON.stringify([...new Set(filteredRoutes.map(r => r.shortName))].sort()) : null;
  const modeRoutes = useMemo(() => (modeRoutesKey ? new Set(JSON.parse(modeRoutesKey) as string[]) : null), [modeRoutesKey]);
  useEffect(() => { onModeRoutes?.(modeRoutes); }, [onModeRoutes, modeRoutes]);
  useEffect(() => () => onModeRoutes?.(null), [onModeRoutes]);

  return { routes, routeFilters, activeFilter, setActiveFilter, filteredRoutes, modeRoutes };
}
