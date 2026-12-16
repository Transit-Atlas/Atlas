import React, { useMemo } from 'react';
import { countOf } from '../../../shared/overflowText';
import { routeLabels } from '../../../shared/format';
import CardRouteList from '../../components/Interval/CardRouteList';
import { AgencyCardTop, CardHelpNotice, CARD_HEADER_BLOCK, CardReportButton, REPORT_REASON } from '../../components/Interval/cardUi';
import { historyRouteMatchesQuery } from '../../utils/historyRouteSearch';
import { buildRouteModeFilters, routeMatchesModeFilter, type RouteModeFilterKey } from '../../utils/routeModeFilters';
import { routesForYear } from '../../../shared/historyV2Reader';
import { historyDayHasPeriods, historyDayPeriodValue, passesHistoryLimit, type HistoryView } from '../../../shared/historyYearMap';
import Panel, { PanelBody } from '../../components/ui/Panel';
import { reportDetails, REPORT_DETAIL_LABELS } from '../../utils/reportIssue';
import ModeFilterPillRow from '../../components/ui/ModeFilterPillRow';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { HISTORY_BACK_TO_AGENCIES, HISTORY_NO_TRIPS_LABEL, HISTORY_ROUTE_NOT_COVERED, HISTORY_ROUTE_ORDER_NOTE, NO_ROUTES_LOADED, noRoutesMatchText, historyWeekendPeriodsMissingNote } from '../../../shared/noticeCopy';
import type { AgencyHistory, RouteHistoryEntry, RouteSnapshot } from './types';
import { historyEnds, historyStep, routeHistorySnapshots } from './historySnapshots';

export function HistoryAgencyPanel({
  agencyHistory,
  onRouteSelect,
  onBack,
  routeQuery,
  activeFilter,
  setActiveFilter,
  frameClassName,
  frameStyle,
  nameParts,
  selectedYear,
  view,
  missingRoute = false,
}: {
  /** A route was asked for that History has no past schedules for (N55). */
  missingRoute?: boolean;
  /** The Time and Frequency chips: the list shows the period's values and only routes within the limit. */
  view: HistoryView;
  /** The agency's name and place, as the agency card and About list show them. */
  nameParts: { primary: string; secondary?: string };
  agencyHistory: AgencyHistory;
  onRouteSelect: (routeShortName: string) => void;
  /** Back to the agency chooser. */
  onBack: () => void;
  /** The top search bar's text while this agency is open (it searches the agency's routes). Held by History so it can live in the URL. */
  routeQuery: string;
  activeFilter: RouteModeFilterKey | null;
  setActiveFilter: (key: RouteModeFilterKey | null) => void;
  frameClassName: string;
  frameStyle: React.CSSProperties;
  /** The slider's year: the list shows that year's routes and values, as the map does (CIV-457). */
  selectedYear: number;
}) {
  // The year's routes, each with its one snapshot that year (routesForYear, the map's source).
  const yearRoutes = useMemo(
    () => (selectedYear > 0 ? routesForYear<RouteSnapshot, RouteHistoryEntry>(agencyHistory, selectedYear) : []),
    [agencyHistory, selectedYear],
  );

  // The header's range ends at the chosen year: years after it are not on screen yet.
  const throughYears = useMemo(() => {
    const through = selectedYear > 0 ? selectedYear : Number.POSITIVE_INFINITY;
    return agencyHistory.routes.flatMap(r => r.snapshots.map(s => s.year).filter(y => y <= through));
  }, [agencyHistory, selectedYear]);
  const minYear = throughYears.length ? Math.min(...throughYears) : 0;
  const maxYear = throughYears.length ? Math.max(...throughYears) : 0;

  const routeRows = useMemo(() => {
    const q = routeQuery.trim().toLowerCase();
    // "Biggest changes first", among the routes that ran in the selected year and by their change up to that year.
    return yearRoutes
      // Only routes within the Frequency limit in the chosen period, as on the map (CIV-392).
      .filter(({ snapshot }) => passesHistoryLimit(historyDayPeriodValue(snapshot, view.day, view.period), view.maxHeadway, view.period))
      .map(({ route, snapshot: yearSnapshot }) => {
        if (route.snapshots.length === 0) return null;
        // CIV-6036: a route whose two ends were read in different ways counts as unchanged in the order.
        // The ends stop at the chosen year, so a change still to come cannot put a route first at an earlier year.
        const ends = historyEnds(route, view.period, view.day, selectedYear > 0 ? selectedYear : undefined);
        const ratio = ends?.comparable ? ends.lastMin / ends.firstMin : 1;
        const worse = ratio > 1.05;
        const better = ratio < 0.95;
        return { route, ratio, worse, better, yearSnapshot };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .filter(({ route }) => historyRouteMatchesQuery(route, q))
      .sort((a, b) => {
        // Biggest frequency swing first (worse, then better, then flat)
        if (a.worse && b.worse) return b.ratio - a.ratio;
        if (a.better && b.better) return a.ratio - b.ratio;
        if (a.worse !== b.worse) return a.worse ? -1 : 1;
        if (a.better !== b.better) return a.better ? -1 : 1;
        return 0;
      });
  }, [yearRoutes, routeQuery, view, selectedYear]);

  const filterRoutes = useMemo(() => yearRoutes.map(({ route }) => ({
    routeShortName: route.routeShortName,
    routeLongName: route.routeName,
    routeType: route.currentRouteType,
    busSubType: route.currentBusSubType,
    agencySlug: route.memberSlug ?? agencyHistory.slug,
  })), [yearRoutes, agencyHistory.slug]);

  const routeFilters = useMemo(() => buildRouteModeFilters(filterRoutes), [filterRoutes]);

  // CIV-1425: on Saturday or Sunday, an agency with no route storing that day's values by time of day says so once.
  const weekendPeriodsMissing = useMemo(() => {
    const day = view.day;
    if (day === 'Weekday') return null;
    return agencyHistory.routes.some(r => r.snapshots.some(s => historyDayHasPeriods(s, day))) ? null : day;
  }, [agencyHistory, view.day]);

  const visibleRouteRows = useMemo(() => {
    if (!activeFilter) return routeRows;
    return routeRows.filter(({ route }) => routeMatchesModeFilter({
      routeShortName: route.routeShortName,
      routeLongName: route.routeName,
      routeType: route.currentRouteType,
      busSubType: route.currentBusSubType,
      agencySlug: route.memberSlug ?? agencyHistory.slug,
    }, activeFilter));
  }, [activeFilter, agencyHistory.slug, routeRows]);

  return (
    // The agency card's placement: sidebar Panel, 80px from the top, the search bar's width.
    <Panel sidebar enter data-report-anchor="true" className={frameClassName} style={frameStyle}>
      {/* Header: the agency card's header block, with the route filter and mode pills inside it. */}
      <div className={CARD_HEADER_BLOCK}>
        <AgencyCardTop
          as="h2"
          name={nameParts.primary}
          place={nameParts.secondary}
          back={{ to: HISTORY_BACK_TO_AGENCIES, onClick: onBack }}
          facts={[countOf(selectedYear > 0 ? yearRoutes.length : agencyHistory.routes.length, 'route'), minYear === maxYear ? String(minYear) : `${minYear}–${maxYear}`].join(' · ')}
          report={(
            <CardReportButton
              title={`History: ${agencyHistory.name}`}
              details={reportDetails([[REPORT_DETAIL_LABELS.agency, agencyHistory.name]])}
              excludeReasons={[REPORT_REASON.stop, REPORT_REASON.line]}
            />
          )}
        >
          {/* N55 (Ryan): a linked route History has no past schedules for says so, above the agency's list. */}
          {missingRoute && <CardHelpNotice className="mt-1" message={HISTORY_ROUTE_NOT_COVERED} />}
          {weekendPeriodsMissing && <CardHelpNotice className="mt-1" message={historyWeekendPeriodsMissingNote(weekendPeriodsMissing)} />}
          {!routeQuery && !activeFilter && (
            <CardHelpNotice className="mt-1" message={HISTORY_ROUTE_ORDER_NOTE} />
          )}
        </AgencyCardTop>
        {routeFilters.length > 0 && (
          <ModeFilterPillRow filters={routeFilters} selected={activeFilter} onSelect={setActiveFilter} />
        )}
      </div>

      <PanelBody>
        {visibleRouteRows.length === 0 && (
          <PanelEmpty>{routeQuery || activeFilter ? noRoutesMatchText(routeFilters.find(f => f.key === activeFilter)?.label) : NO_ROUTES_LOADED}</PanelEmpty>
        )}
        <CardRouteList
          rows={visibleRouteRows.map(({ route, yearSnapshot }) => {
            // That year's value on the day (Weekday unless the day picker says otherwise): a number, limited,
            // no trips (weekend only), or unknown (no badge), never guessed.
            const value = historyDayPeriodValue(yearSnapshot, view.day, view.period);
            // The change from the route's previous snapshot, as on the route view's rows (numbers only).
            const oldestFirst = routeHistorySnapshots(route).oldestFirst;
            const previous = oldestFirst[oldestFirst.indexOf(yearSnapshot) - 1];
            const delta = historyStep(yearSnapshot, previous, view.period, view.day);
            return {
              key: route.routeShortName,
              route: routeLabels({ shortName: route.routeShortName, longName: route.routeName, routeType: route.currentRouteType ?? undefined, agencySlug: route.memberSlug ?? agencyHistory.slug }),
              headway: value.kind === 'value' ? value.min : undefined,
              limited: value.kind === 'limited' || value.kind === 'none',
              ...(value.kind === 'none' ? { limitedLabel: HISTORY_NO_TRIPS_LABEL } : {}),
              headwaySuffix: delta ? (delta > 0 ? `+${delta}` : `${delta}`) : undefined,
              headwaySuffixTone: delta ? (delta > 0 ? 'negative' as const : 'positive' as const) : undefined,
            };
          })}
          onSelect={onRouteSelect}
        />
      </PanelBody>
    </Panel>
  );
}
