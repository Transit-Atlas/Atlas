import { forwardRef } from 'react';
import { nameCase } from '../../../shared/format';
import { CardReportButton, HeadwayBadge, LimitedBadge, REPORT_REASON } from './cardUi';
import { reportDetails } from '../../utils/reportIssue';
import { headwayEvery } from '../../utils/headwayText';
import { IRREGULAR_PERIOD_SHORT_LABEL, routeListBadgeLabel } from '../../../shared/effectiveHeadway';
import { LIMITED_SERVICE_LABEL } from '../../../shared/noticeCopy';
import type { NearbyRoute } from '../../hooks/useNearbyRoutes';
import { HOVER_TRANSITION } from '../../styles';
import { SidebarReportPanel, PanelBody, PanelTitleBar } from '../ui/Panel';
import ListRow from '../ui/ListRow';
import { ROUTE_ROW_NAME } from '../RouteRowName';
import PanelEmpty from '../ui/PanelEmpty';
import { loadingText, NEAR_YOU_TITLE, NO_ROUTES_NEARBY } from '../../../shared/noticeCopy';
import { metresText } from '../../../shared/unitText';

interface NearbyRoutesPanelProps {
  routes: NearbyRoute[];
  loading?: boolean;
  setSelectedRoute: (key: string | null) => void;
  sidebarLeft?: number;
  /** The search bar's width on desktop, so the card lines up with it like every other card. */
  searchBarWidth?: number;
  /** The point the list is near, and the day and period it reads, for a report (CIV-932). */
  point?: { lat: number; lon: number } | null;
  day?: string;
  period?: string;
}

/** What a report from Near You sends (CIV-932): the point, the day and period, and every route listed with its nearest stop and value. */
export function nearYouReportDetails(routes: readonly NearbyRoute[], point: { lat: number; lon: number } | null | undefined, day?: string, period?: string): string {
  return reportDetails([
    ['Point', point ? `${point.lat.toFixed(5)},${point.lon.toFixed(5)}` : 'unknown'],
    ['Day', day ?? 'unknown'],
    ['Period', period ?? 'unknown'],
    '**Listed:**',
    ...(routes.length > 0
      ? routes.map(r => `- ${r.agencyName} ${r.displayShortName ?? r.routeShortName}${r.routeLongName ? ` ${r.routeLongName}` : ''} (${r.rKey}): ${r.noRegular ? IRREGULAR_PERIOD_SHORT_LABEL : r.limited ? LIMITED_SERVICE_LABEL : r.headway != null ? headwayEvery(r.headway) : 'no value'}, nearest stop ${r.nearestStopName}, ${metresText(r.distanceMeters)}`)
      : ['- Nothing listed']),
  ]);
}

export const NearbyRoutesPanel = forwardRef<HTMLDivElement, NearbyRoutesPanelProps>(function NearbyRoutesPanel({
  routes,
  loading = false,
  setSelectedRoute,
  sidebarLeft,
  searchBarWidth,
  point,
  day,
  period,
}, ref) {
  return (
    // The left card slot at the shared card width, where the in-view lists open (CIV-930).
    <SidebarReportPanel ref={ref} sidebarLeft={sidebarLeft} searchBarWidth={searchBarWidth}>
      {/* The list shows data, so it has the report flag (CIV-932), as the Night list does. */}
      <PanelTitleBar title={NEAR_YOU_TITLE} action={(
        <CardReportButton
          title={NEAR_YOU_TITLE}
          details={nearYouReportDetails(routes, point, day, period)}
          excludeReasons={[REPORT_REASON.line]}
        />
      )} />

      {loading ? (
        <PanelEmpty kind="loading">{loadingText('nearby routes')}</PanelEmpty>
      ) : routes.length === 0 ? (
        <PanelEmpty>{NO_ROUTES_NEARBY}</PanelEmpty>
      ) : (
        <PanelBody>
          {routes.map(r => (
            <ListRow
              key={r.rKey}
              variant="spaced"
              onClick={() => setSelectedRoute(r.rKey)}
            >
              <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                <div className="flex flex-wrap items-start gap-x-2 gap-y-0.5">
                  {r.displayShortName ? (
                    <span className={`text-xs leading-snug font-black text-[var(--text-primary)] group-hover:text-[var(--accent)] ${HOVER_TRANSITION} shrink-0`}>
                      {r.displayShortName}
                    </span>
                  ) : null}
                  {/* The name takes the row's free width and wraps between words, like the route card's direction rows;
                      it sizes to its text and never splits a word (its narrowest is its longest word), so the badge sits beside a name that fits and moves to the next line only when it can't. */}
                  {/* The list rule (CIV-928): the name after a number is the light weight, in its own colour. */}
                  <span className={r.displayShortName
                    ? `flex-auto text-xs leading-snug ${ROUTE_ROW_NAME}`
                    : `flex-auto text-xs leading-snug font-black text-[var(--text-primary)] group-hover:text-[var(--accent)] ${HOVER_TRANSITION}`}
                    title={r.routeLongName || r.agencyName}>
                    {r.routeLongName || r.agencyName}
                  </span>
                  {/* The frequency as every other route row shows it: the shared badge with its tier dot, kept on the right
                      even when a long name pushes it to its own line. */}
                  {r.headway != null ? (
                    <HeadwayBadge
                      headway={r.headway}
                      colorHeadway={r.colorHeadway}
                      label={routeListBadgeLabel(r)}
                      estimatedTimes={r.estimated}
                      stacked
                      className="ml-auto"
                    />
                  ) : (r.limited || r.noRegular) ? (
                    <LimitedBadge label={r.noRegular ? IRREGULAR_PERIOD_SHORT_LABEL : LIMITED_SERVICE_LABEL} className="ml-auto" />
                  ) : (
                    // No frequency and no words: the grey dot alone, as the row showed before the shared badge.
                    <LimitedBadge className="ml-auto" />
                  )}
                </div>
                <p className="text-xs text-[var(--text-dim)] font-medium truncate leading-tight">
                  {nameCase(r.nearestStopName, 'stop')} · {metresText(r.distanceMeters)}
                </p>
              </div>
            </ListRow>
          ))}
        </PanelBody>
      )}
    </SidebarReportPanel>
  );
});
