import { useMemo, useCallback } from 'react';
import type { ShapeProperties, TimePeriod, DayType } from '../../../hooks/useIntervalStats';
import { routeLabels } from '../../../../shared/format';
import { agencyNames } from '../../../../shared/agencyName';
import { compareSide, type RouteListDisplay } from '../../../../shared/effectiveHeadway';
import { routeReading } from '../../../../shared/routeReading';
import { combineSuggestedRouteNames, suggestedRouteGroupKey, suggestedRouteLabelShortName } from '../../../utils/routeSuggestion';
import { buildRouteFacts, labelShortNameOf } from '../../../../shared/routeFacts';
import { compareHeadwayThenNumber } from '../../../utils/sortCompare';
import { foldFasterRow } from '../../../utils/fasterRowRule';
import { HEADWAY_NO_SERVICE_FROM } from '../../../../shared/rules/limits';
import type { CompareSide } from '../../../utils/compareSides';

/** The focused-search suggestions: notable routes, those not already recent, and each route's row reading. */
export function useSuggestedRoutes({ layers, searchFocused, drawnAgencySlugs, currentDay, period, recentlyViewed, compareActive, compareSideB }: {
  layers: Record<string, GeoJSON.FeatureCollection>;
  searchFocused: boolean;
  drawnAgencySlugs?: readonly string[];
  currentDay: DayType;
  period: TimePeriod;
  recentlyViewed: Array<{ key: string }>;
  compareActive: boolean;
  compareSideB: CompareSide | null;
}) {
  // Compute notable routes fallback
  // Only shown in the focused-search suggestions; skipped otherwise because the scan is
  // quadratic in route features and reran on every layer update (froze Live zooming, CIV-218).
  // A parent may pass a new array with the same agencies on every render (each keystroke); the scan keys on the agencies.
  const drawnKey = drawnAgencySlugs ? drawnAgencySlugs.join('|') : null;
  const notableRoutes = useMemo(() => {
    if (!searchFocused) return [];
    const routes = new Map<string, { key: string; shortName: string; labelShortName: string; agencySlug: string; longNames: string[]; agencyName: string; routeType?: number; headway: number; limited: boolean; noRegular?: boolean; tripsText?: string; sharedHeadway?: number; wideRange?: true; edgeText?: string; estimated?: readonly number[]; colorHeadway?: number }>();
    const drawn = drawnAgencySlugs ? new Set(drawnAgencySlugs) : null;
    for (const [slug, fc] of Object.entries(layers)) {
      if (!fc?.features || (drawn && !drawn.has(slug))) continue;
      // CIV-4184 (#2188): one pass groups the agency's features by route, and each route is read once. Filtering every feature
      // again for each feature was quadratic and froze the page on focusing the search box and while typing.
      const featuresByRoute = new Map<string, { facts: ReturnType<typeof buildRouteFacts>; props: ShapeProperties[] }>();
      for (const candidate of fc.features) {
        const candidateProps = candidate.properties as ShapeProperties;
        if (candidateProps.stopId || (candidateProps.day !== undefined && candidateProps.day !== currentDay)) continue;
        const facts = buildRouteFacts(candidateProps, slug);
        const entry = featuresByRoute.get(facts.key);
        if (entry) entry.props.push(candidateProps);
        else featuresByRoute.set(facts.key, { facts, props: [candidateProps] });
      }
      const displayByRoute = new Map<string, RouteListDisplay>();
      for (const f of fc.features) {
        const p = f.properties as ShapeProperties;
        if (!p.routeId || p.stopId || (p.day !== undefined && p.day !== currentDay)) continue;
        const facts = buildRouteFacts(p, slug);
        const groupKey = `${slug}::${suggestedRouteGroupKey(slug, facts.shortName)}`;
        let display = displayByRoute.get(facts.key);
        if (!display) {
          display = routeReading(featuresByRoute.get(facts.key)?.props ?? [], period).list;
          displayByRoute.set(facts.key, display);
        }
        const headway = display.headway ?? HEADWAY_NO_SERVICE_FROM;
        const limited = display.limited;
        const noRegular = display.noRegular === true;
        const tripsText = display.tripsText;
        const sharedHeadway = display.sharedHeadway;
        const wideRange = display.wideRange;
        const colorHeadway = display.colorHeadway;
        const edgeText = display.edgeText;
        const estimated = display.estimated;
        const shortName = facts.shortName;
        const longName = facts.longName || '';
        const agencyName = agencyNames(facts.agencyName).name;
        const existing = routes.get(groupKey);
        if (!existing) {
          routes.set(groupKey, { key: facts.key, shortName: suggestedRouteGroupKey(slug, shortName), labelShortName: suggestedRouteLabelShortName(slug, shortName, labelShortNameOf(p)), agencySlug: slug, longNames: longName ? [longName] : [], agencyName, routeType: facts.routeType, headway, limited, noRegular, tripsText, sharedHeadway, ...(wideRange ? { wideRange } : {}), edgeText, ...(estimated ? { estimated } : {}), colorHeadway });
        } else {
          if (longName && !existing.longNames.includes(longName)) existing.longNames.push(longName);
          const { takesReading, holdsWords } = foldFasterRow(existing.headway, headway, h => h < HEADWAY_NO_SERVICE_FROM);
          if (takesReading) {
            existing.headway = headway;
            existing.sharedHeadway = sharedHeadway;
            existing.wideRange = wideRange;
            existing.edgeText = edgeText;
            existing.estimated = estimated;
            existing.colorHeadway = colorHeadway;
          }
          existing.limited = holdsWords && (existing.limited || limited);
          existing.noRegular = holdsWords && (existing.noRegular === true || noRegular);
          existing.tripsText = holdsWords && existing.tripsText === tripsText ? tripsText : undefined;
        }
      }
    }
    return [...routes.values()]
      // The label is built here, once the group's long names are combined; the row keeps only its identity and label.
      .map(({ labelShortName, ...route }) => {
        const longName = combineSuggestedRouteNames(route.longNames) ?? '';
        return { ...route, longName, label: routeLabels({ shortName: labelShortName, longName, routeType: route.routeType, agencySlug: route.agencySlug, agencyName: route.agencyName }) };
      })
      .sort(compareHeadwayThenNumber)
      .slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- drawnKey stands for drawnAgencySlugs: a new array with the same agencies must not rerun the scan
  }, [layers, period, currentDay, searchFocused, drawnKey]);

  const suggestedRoutes = useMemo(() => {
    const viewedKeys = new Set(recentlyViewed.map(r => r.key));
    return notableRoutes.filter(r => !viewedKeys.has(r.key));
  }, [notableRoutes, recentlyViewed]);

  const compareListSideB = compareActive ? compareSideB : null;
  const displayForRouteKey = useCallback((key: string): RouteListDisplay => {
    const [slug, routeId] = key.split('::');
    const fc = layers[slug];
    const feat = fc?.features.find(f => {
      const p = f.properties as ShapeProperties;
      return p.routeId === routeId && !(p as { stopId?: string }).stopId;
    });
    if (!feat) return { headway: null, limited: false };
    const displayOn = (day: DayType, onPeriod: TimePeriod) => routeReading(fc?.features
      .filter(candidate => {
        const p = candidate.properties as ShapeProperties;
        return !p.stopId && p.routeId === routeId && (p.day === undefined || p.day === day);
      })
      .map(candidate => candidate.properties as ShapeProperties) ?? [], onPeriod).list;
    const display = displayOn(currentDay, period);
    // Compare (CIV-844): the row reads both maps, each on its own day and time.
    return compareListSideB ? { ...display, compare: { A: compareSide(display), B: compareSide(displayOn(compareListSideB.day, compareListSideB.period)) } } : display;
  }, [layers, period, currentDay, compareListSideB]);
  return { notableRoutes, suggestedRoutes, displayForRouteKey };
}
