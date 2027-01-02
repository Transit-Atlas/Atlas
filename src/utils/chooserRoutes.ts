import type { Agency } from '../App';
import type { AgencyLayers } from '../hooks/useAgencyData';
import type { TimePeriod } from '../hooks/useIntervalStats';
import { routePassesHeadwayFilter } from '../../shared/routeHeadwayFilter';
import { filterHeadway } from '../../shared/routeReadingFields';
import { headwayToTierColor, type ColorVisionMode } from '../../shared/colors';
import { routeLabels } from '../../shared/format';
import { compareAgencyName, compareRouteNumber } from './sortCompare';
import { agencyNames, placeAlreadyInName } from '../../shared/agencyName';
import { buildRouteFacts } from '../../shared/routeFacts';
import { agencyEntryName } from '../../shared/agencyGroups';
import { buildRouteKey, splitRouteKey } from '../../shared/routeKey';
import { routeReading } from '../../shared/routeReading';
import { listEdgeText } from '../../shared/effectiveHeadway';
import { IRREGULAR_PERIOD_SHORT_LABEL } from '../../shared/noticeCopy';
import type { ShapeProperties } from '../hooks/useIntervalStats';

/**
 * One row of the route chooser (the list shown when a map click hits several routes): the route's label, agency and
 * colour from its loaded feature. With no loaded feature its route ID is the last resort, never the whole key (CIV-984).
 * The dot is the map line's colour for the day and period on screen (#1246): the same filterHeadway the line and the
 * route card's dot read, never the stored tier (a stricter whole-day grade that disagrees with the line on most routes).
 */
export function chooserRouteRow(key: string, layers: AgencyLayers, agencies: Agency[], colorMode: ColorVisionMode, day?: string, period: TimePeriod = 'all') {
  // A key with a branch never equals route facts' key (agency and route only): match it with the feature's own branch (CIV-984).
  const { agencySlug: keySlug, routeId: keyRouteId } = splitRouteKey(key);
  for (const [slug, fc] of Object.entries(layers)) {
    const matches = fc.features.filter(feat => {
      const p = feat.properties as any;
      return buildRouteFacts(p, slug).key === key || buildRouteKey(slug, String(p.routeId), p.routeBranch) === key;
    });
    const f = matches[0];
    if (f) {
      const p = f.properties as any;
      const facts = buildRouteFacts(p, slug);
      const agency = agencies.find(a => a.slug === slug);
      // A parent's feed is listed under the parent (one entry per agency or region, shared/agencyGroups.ts).
      const agencyName = agency ? agencyEntryName(agency, agencyNames(facts.agencyName).name) : agencyNames(facts.agencyName).name;
      const grouped = agency != null && agencyName !== agencyNames(facts.agencyName).name;
      // The place beside the agency's name in the chooser's heading, unless the name already says it (CIV-971).
      const place = agency ? agencyNames({ name: grouped ? agencyName : agency.name, cities: agency.cities, displayArea: agency.displayArea, nameQualifier: grouped ? undefined : agency.nameQualifier }).list.secondary : undefined;
      const agencyPlace = place && !placeAlreadyInName(agencyName, place) ? place : undefined;
      // The chooser's own key (with its branch), so picking a row opens the route it listed.
      // The route's features on the day shown; a route passes on any of them, so its best value is the colour drawn.
      // No dot where the map draws nothing: no feature on the day, or no service in the period (the card shows no badge
      // there either). A route that runs with no value is drawn grey, as the card's "limited" dot is.
      const onDay = matches.filter(feat => day == null || (feat.properties as any).day == null || (feat.properties as any).day === day);
      const onDayProps = onDay.map(feat => feat.properties as object);
      const runs = onDayProps.length > 0 && routePassesHeadwayFilter(onDayProps, period, undefined, Infinity);
      const values = onDayProps.map(props => filterHeadway(props, period)).filter((value): value is number => value != null);
      const color = runs ? headwayToTierColor(values.length > 0 ? Math.min(...values) : null, colorMode) : undefined;
      // CIV-7391: the dot's frequency for a screen reader, in the words the route lists use.
      const reading = runs ? routeReading(onDayProps as ShapeProperties[], period) : undefined;
      const frequency = reading && (listEdgeText(reading.list.edgeText, reading.list.estimated) ?? reading.text() ?? (reading.list.limited ? IRREGULAR_PERIOD_SHORT_LABEL : undefined));
      return { key, shortName: facts.shortName, label: facts.label, longName: facts.longName ?? '', agencyName, agencyPlace, agencySlug: slug, routeType: facts.routeType, color, frequency };
    }
  }
  // No loaded feature at all: the route ID is the last resort, never the whole key.
  return { key, shortName: key, label: routeLabels({ shortName: keyRouteId || key, longName: '' }), longName: '', agencyName: '', agencySlug: keySlug || undefined, routeType: undefined as number | undefined, color: undefined as string | undefined, frequency: undefined as string | undefined };
}

/** The route chooser's rows: each route once by the name riders see, by agency and then number. The main map's list and Studio's Live (CIV-6392). */
export function chooserRouteRows(keys: readonly string[], layers: AgencyLayers, agencies: Agency[], colorMode: ColorVisionMode, day?: string, period: TimePeriod = 'all') {
  const seen = (r: ReturnType<typeof chooserRouteRow>) => `${r.agencyName.trim().toLowerCase()}::${routeLabels({ shortName: r.shortName, longName: r.longName, routeType: r.routeType, agencySlug: r.agencySlug, agencyName: r.agencyName }).text.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  const rows = new Map<string, ReturnType<typeof chooserRouteRow>>();
  for (const key of keys) {
    const row = chooserRouteRow(key, layers, agencies, colorMode, day, period);
    if (!rows.has(seen(row))) rows.set(seen(row), row);
  }
  return [...rows.values()].sort((a, b) => compareAgencyName(a.agencyName, b.agencyName)
    || compareRouteNumber(a.shortName, b.shortName, a.longName, b.longName));
}
