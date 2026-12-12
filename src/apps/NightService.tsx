import { useEffect, useMemo, useState } from 'react';
import { groupAgencies, groupHome } from '../../shared/agencyGroups';
import { Moon } from 'lucide-react';
import { useViewport } from '../context/ViewportContext';
import { useColorMode } from '../hooks/useColorMode';
import { getNightServiceTierColor } from '../../shared/colors';
import { R2_PUBLIC_URL } from '../../shared/config';
import { countOf } from '../../shared/overflowText';
import type { NightServiceFrequency } from '../../shared/nightService';
import { DEFAULT_NIGHT_GRADE, routeNightGrade, rowPassesNightGrade, NIGHT_GRADE_WIDEST, NIGHT_HOURS_LABEL } from '../../shared/nightService';
import Panel, { PanelBody, PanelTitleBar } from '../components/ui/Panel';
import CardRouteList from '../components/Interval/CardRouteList';
import { CardReportButton, REPORT_REASON } from '../components/Interval/cardUi';
import { reportDetails } from '../utils/reportIssue';
import { routeLabels } from '../../shared/format';
import { agencyNames } from '../../shared/agencyName';
import { headwayEvery, headwayOrBetter } from '../utils/headwayText';
import ResearchInfo, { useResearchZoomedOut } from '../components/ResearchInfo';
import { NIGHT_INFO_HEADING, NIGHT_LIST_TITLE, nightReportTitle, nightRuleText } from '../../shared/researchRules';
import { compareRouteNumber } from '../utils/sortCompare';
import PanelEmpty from '../components/ui/PanelEmpty';
import { CARD_SUMMARY } from '../components/Interval/cardUi';
import AgencyGroupHeader from '../components/ui/AgencyGroupHeader';
import AgencyName from '../components/ui/AgencyName';
import { loadingText, NIGHT_LOAD_FAILED, nightNoRoutesNotice, NO_AGENCIES_MATCH_SEARCH, ZOOM_IN_TO_SEE_ROUTES, OVERNIGHT_PART_OF_ROUTE } from '../../shared/noticeCopy';
import { nightRouteKey, nightRoutesInView, type NightServiceFeatureProperties } from '../utils/nightRoutesInView';

interface NightServiceRoute {
  agencySlug: string;
  agencyName: string;
  region: string | null;
  routeShortName: string | null;
  routeLongName: string | null;
  directionId: number | null;
  headsign: string | null;
}

interface NightServiceRouteSummary {
  routeId: string | null;
  routeShortName: string | null;
  routeLongName: string | null;
  /** GTFS route_type, from the map's route features (needed to decide whether a numeric id is hidden). */
  routeType?: number;
  partOfRoute?: boolean;
  destinations: string[];
  /** The feed this route was read from: the section's own slug, or one member's under a parent agency (CIV-1963). */
  agencySlug: string;
}

/** What a report from the Night list sends (CIV-932): the view, every agency and route it lists with its night value, and the map's bounds. */
function nightReportDetails(
  frequency: NightServiceFrequency,
  agencies: { name: string; routes: string[] }[],
  bounds: { n: number; s: number; e: number; w: number } | null | undefined,
): string {
  return reportDetails([
    ['Mode', `routes ${headwayOrBetter(frequency)} from ${NIGHT_HOURS_LABEL}`],
    ['Map bounds', bounds ? `${bounds.s.toFixed(4)},${bounds.w.toFixed(4)} to ${bounds.n.toFixed(4)},${bounds.e.toFixed(4)}` : 'unknown'],
    '**Listed:**',
    ...(agencies.length > 0 ? agencies.flatMap(agency => [`- ${agency.name}`, ...agency.routes.map(route => `  - ${route}`)]) : ['- Nothing listed']),
  ]);
}

/** Each feed's Night list section (CIV-1963): its parent's, keyed by the home feed and named for the parent, else its own. */
export function nightSections(catalog: ReadonlyArray<{ slug: string; parentAgency?: string }>): Map<string, { slug: string; name?: string }> {
  const out = new Map<string, { slug: string; name?: string }>();
  for (const g of groupAgencies(catalog)) for (const m of g.members) out.set(m.slug, { slug: groupHome(g).slug, ...(g.parent ? { name: g.parent.name } : {}) });
  return out;
}

function nightRouteLabel(route: NightServiceRouteSummary, agency: { slug: string; agencyName: string }) {
  const label = routeLabels({ shortName: route.routeShortName, longName: route.routeLongName, routeType: route.routeType, agencySlug: agency.slug, agencyName: agency.agencyName });
  return label.primary ? label : { primary: 'Unnamed route', secondary: undefined };
}

interface NightServiceIndexFile {
  criteria: string;
  agencyCount: number;
  routeCount: number;
  routes: NightServiceRoute[];
}

interface Props {
  active?: boolean;
  layers: Record<string, GeoJSON.FeatureCollection>;
  query?: string;
  frequency: NightServiceFrequency;
  onRouteSelect?: (agencySlug: string, routeId: string) => void;
  /** The info card's back link: leaves Night for the main map at the same spot (CIV-929). */
  onBackToMap: () => void;
  /** A route is selected: its card takes this panel's place, as in Live. */
  selectionActive?: boolean;
  /** The agency registry, for each agency's short name and place (CIV-998). */
  agencyCatalog?: ReadonlyArray<{ slug: string; name: string; cities?: string[]; displayArea?: string; nameQualifier?: string; parentAgency?: string }>;
}

export default function NightService({ active, layers, query = '', frequency, onRouteSelect, onBackToMap, selectionActive = false, agencyCatalog = [] }: Props) {
  const [data, setData] = useState<NightServiceIndexFile | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const { bounds } = useViewport();
  // Below the detail zoom the route data isn't loaded, so an empty list means zoomed out, not no service (CIV-1337, #1817).
  const zoomedOut = useResearchZoomedOut(query);
  const colorMode = useColorMode();
  const visibleRoutes = useMemo(
    () => (Object.keys(layers).length === 0 ? [] : nightRoutesInView(layers, frequency, bounds)),
    [bounds, layers, frequency],
  );
  // Every row of each route that runs at night, in either view and anywhere on the map, so a route's night
  // value covers all of it: a direction that only makes 60 keeps the route at 60 in the 30 view too (CIV-931).
  const nightGrades = useMemo(() => {
    const rows = new Map<string, NightServiceFeatureProperties[]>();
    for (const [agencySlug, collection] of Object.entries(layers)) {
      for (const feature of collection.features) {
        const properties = feature.properties as NightServiceFeatureProperties | null;
        if (!properties || !rowPassesNightGrade(properties, NIGHT_GRADE_WIDEST)) continue;
        const key = nightRouteKey(agencySlug, properties);
        rows.set(key, [...(rows.get(key) ?? []), properties]);
      }
    }
    return new Map([...rows].map(([key, routeRows]) => [key, routeNightGrade(routeRows)]));
  }, [layers]);
  useEffect(() => {
    fetch(`${R2_PUBLIC_URL}/atlas/night-service.json`, { cache: 'no-store' })
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<NightServiceIndexFile>;
      })
      .then((json: NightServiceIndexFile) => {
        setData(json);
        setLoadState('ready');
      })
      .catch(() => {
        // The map features are authoritative for what is visible. The index only
        // enriches them with agency regions and destination labels.
        setData({ criteria: '', agencyCount: 0, routeCount: 0, routes: [] });
        setLoadState('ready');
      });
  }, []);

  const agencies = useMemo(() => {
    if (!data) return [];
    const indexRoutes = new Map(data.routes.map(route => [
      nightRouteKey(route.agencySlug, route),
      route,
    ]));
    // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds are one section under its name, with a
    // route in two of them listed once. A section is keyed by its home feed's slug.
    const sectionOf = nightSections(agencyCatalog);
    const byAgency = new Map<string, { agencyName: string; parentName?: string; region: string | null; routes: Map<string, NightServiceRouteSummary> }>();
    for (const visible of visibleRoutes) {
      const properties = visible.properties;
      const routeKey = nightRouteKey(visible.agencySlug, properties);
      const indexed = indexRoutes.get(routeKey);
      const section = sectionOf.get(visible.agencySlug) ?? { slug: visible.agencySlug };
      const entry = byAgency.get(section.slug) ?? {
        agencyName: section.name ?? properties.agencyName ?? indexed?.agencyName ?? visible.agencySlug,
        ...(section.name ? { parentName: section.name } : {}),
        region: indexed?.region ?? null,
        routes: new Map(),
      };
      const summaryKey = `${properties.routeShortName ?? ''}::${properties.routeLongName ?? ''}`;
      const summary = entry.routes.get(summaryKey) ?? {
        routeId: properties.routeId ?? null,
        routeShortName: properties.routeShortName ?? indexed?.routeShortName ?? null,
        routeLongName: properties.routeLongName ?? indexed?.routeLongName ?? null,
        routeType: properties.routeType,
        destinations: [],
        agencySlug: visible.agencySlug,
      };
      // Part of the route only when every lit row of it is partial.
      const partial = frequency !== 30 && properties.nightServicePartOfRoute === true;
      summary.partOfRoute = summary.partOfRoute === undefined ? partial : summary.partOfRoute && partial;
      const headsign = properties.headsign ?? indexed?.headsign;
      if (headsign && !summary.destinations.includes(headsign)) summary.destinations.push(headsign);
      entry.routes.set(summaryKey, summary);
      byAgency.set(section.slug, entry);
    }
    const q = query.trim().toLowerCase();
    // Routes in number order within each agency, by the shared route sort (#1155: MiWay read 2, 3, 1, 7, 17).
    const list = [...byAgency.entries()].map(([slug, entry]) => ({
      slug,
      ...entry,
      routes: [...entry.routes.values()].sort((x, y) => compareRouteNumber(x.routeShortName, y.routeShortName, x.routeLongName, y.routeLongName)),
    }));
    if (!q) return list;
    return list
      .map(agency => ({
        ...agency,
        routes: agency.routes.filter(r =>
          agency.agencyName.toLowerCase().includes(q) ||
          (r.routeShortName ?? '').toLowerCase().includes(q) ||
          (r.routeLongName ?? '').toLowerCase().includes(q) ||
          r.destinations.some(destination => destination.toLowerCase().includes(q))
        ),
      }))
      .filter(agency => agency.agencyName.toLowerCase().includes(q) || agency.routes.length > 0);
  }, [data, query, visibleRoutes, frequency, agencyCatalog]);

  const nightGrade = (route: NightServiceRouteSummary) =>
    nightGrades.get(nightRouteKey(route.agencySlug, route)) ?? DEFAULT_NIGHT_GRADE;

  if (!active) return null;

  return (
    <ResearchInfo heading={NIGHT_INFO_HEADING} onBack={onBackToMap} hidden={selectionActive} below={
      <Panel sidebarSurface data-report-anchor="true" className="min-h-0 flex-1">
        {/* The list shows data, so it has the report flag (CIV-932). */}
        <PanelTitleBar
          icon={<Moon className="w-3 h-3 text-[var(--text-dim)] shrink-0" />}
          title={NIGHT_LIST_TITLE}
          action={
            <CardReportButton
              title={nightReportTitle(frequency)}
              details={nightReportDetails(frequency, agencies.map(agency => ({
                name: agency.agencyName,
                routes: agency.routes.map(route => {
                  const { primary, secondary } = nightRouteLabel(route, agency);
                  return `${secondary ? `${primary} ${secondary}` : primary} (${headwayEvery(nightGrade(route))}${route.partOfRoute ? ', part of the route' : ''})`;
                }),
              })), bounds)}
              excludeReasons={[REPORT_REASON.stop]}
            />
          }
        />

        <PanelBody>
          {loadState === 'loading' && <PanelEmpty kind="loading">{loadingText('overnight service')}</PanelEmpty>}
          {loadState === 'error' && <PanelEmpty kind="error">{NIGHT_LOAD_FAILED}</PanelEmpty>}
          {loadState === 'ready' && agencies.length === 0 && (
            <PanelEmpty>{query.trim() ? NO_AGENCIES_MATCH_SEARCH : zoomedOut ? ZOOM_IN_TO_SEE_ROUTES : nightNoRoutesNotice(frequency)}</PanelEmpty>
          )}
          {loadState === 'ready' && agencies.map((agency, agencyIndex) => (
            <div key={agency.slug}>
              {/* The shared agency heading of the list panels (CIV-1019), with the route count under it in the card facts line's own spacing. */}
              <AgencyGroupHeader rule={agencyIndex > 0 ? 'above' : 'below'}>
                {/* The lists' short name and place (Ryan, CIV-998; CIV-1117 row 17). */}
                <AgencyName {...(agency.parentName ? agencyNames(agency.parentName).list : agencyNames(agencyCatalog.find(a => a.slug === agency.slug) ?? agency.agencyName).list)} />
                <p className={CARD_SUMMARY}>{countOf(agency.routes.length, 'route')}</p>
              </AgencyGroupHeader>
              {/* The agency card's route list (CIV-931): "**300** Bloor-Danforth" and the night frequency on the right.
                  Destinations stay on the route card. */}
              <CardRouteList
                rows={agency.routes.map(route => ({
                  key: `${route.routeShortName ?? ''}-${route.routeLongName ?? ''}`,
                  route: nightRouteLabel(route, agency),
                  // Ryan's approved row: "● every 30 min". The grade is an upper bound, so this never overstates.
                  headway: nightGrade(route),
                  // CIV-1329: the dot takes the night shade of its grade, as the map and key draw it.
                  dotColor: getNightServiceTierColor(nightGrade(route), colorMode),
                  subLabel: route.partOfRoute ? OVERNIGHT_PART_OF_ROUTE : undefined,
                  disabled: !route.routeId || !onRouteSelect,
                }))}
                onSelect={key => {
                  const route = agency.routes.find(r => `${r.routeShortName ?? ''}-${r.routeLongName ?? ''}` === key);
                  if (route?.routeId) onRouteSelect?.(route.agencySlug, route.routeId);
                }}
              />
            </div>
          ))}
        </PanelBody>
      </Panel>
    }>{nightRuleText(frequency)}</ResearchInfo>
  );
}
