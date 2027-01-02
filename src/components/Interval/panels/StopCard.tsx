import PanelEmpty from '../../ui/PanelEmpty';
import React, { useMemo } from 'react';
import { CardBackLink } from '../../CardBack';
import { nameCase } from '../../../../shared/format';
import type { HoveredBranch, TimePeriod } from '../../../hooks/useIntervalStats';
import {
  CardSummaryRow,
  SidebarCardHeader,
  SidebarCardHeaderBlock,
  SidebarCardList,
  SidebarCardSection,
  SidebarCardShell,
  CardReportButton,
  FlaggableValue,
  type CardReportButtonHandle,
  REPORT_REASON,
} from '../cardUi';
import CardDirectionRow from '../RouteDirectionRow';
import { reportDetails } from '../../../utils/reportIssue';
import StopRouteGroup from './StopRouteGroup';
import { stopRouteListed } from '../../../../shared/stopCardLines';
import RouteRowName from '../../RouteRowName';
import { stopRouteBestHeadway, type StopRoute } from '../../../../shared/stopRoutes';
import { compareHeadwayThenNumber } from '../../../utils/sortCompare';
import { listEdgeText, routeListHeadwayText, routeListNoNumberText } from '../../../../shared/effectiveHeadway';
import type { RouteLabel } from '../../../../shared/routeFacts';
import { BACK_TO_MAP_LABEL, stopNoPickupsNotice, stopNoRoutesNotice, stopNoRoutesOnDayNotice, NEARBY_ROUTES_LABEL } from '../../../../shared/noticeCopy';
import { formatPeriodRangeLong, TIME_PERIODS } from '../../../../shared/config';
import { metresText } from '../../../../shared/unitText';
import ModeFilterPillRow from '../../ui/ModeFilterPillRow';

// The stop card's route and branch shapes live with the code that builds them (CIV-997).
export type { StopBranch, StopRoute } from '../../../../shared/stopRoutes';

export interface NearbyConnection {
  rKey: string;
  routeShortName: string;
  /** What the row shows (route facts' label, CIV-984); the short name is only the route's identity. */
  label: RouteLabel;
  routeLongName: string;
  agencyName: string;
  agencySlug?: string;
  routeType?: number;
  headway: number | null;
  /** CIV-1447: the low end of the route card's range, its dot's slower number and its edge words (routeListDisplay). */
  sharedHeadway?: number;
  /** CIV-2909: a range wider than 4x shown because its slow line has its own number. */
  wideRange?: true;
  colorHeadway?: number;
  edgeText?: string;
  /** CIV-6775: the card's trips in place of "Irregular" (routeListDisplay). */
  tripsText?: string;
  /** CIV-6903: edgeText's clock times Atlas worked out, marked "about". */
  estimated?: readonly number[];
  nearestStopName: string;
  distanceMeters: number;
}

export interface CurrentStopData {
  stopName: string;
  direction?: string;
}

/** The back link above the stop's title: "← " + the screen it returns to (CIV-832). */
export interface StopCardBack {
  to: string;
  onClick: () => void;
  /** The link goes back to the stop's agency card, so it already names the agency (its wording can differ from the list's short name, #1102). */
  namesAgency?: boolean;
}

export interface StopCardProps {
  currentStop: CurrentStopData;
  /** Where the back link goes. Without it the link reads "← Map" and just closes the card. */
  back?: StopCardBack;
  setSelectedStop: (s: string | null) => void;
  setSelectedRoute: (r: string | null) => void;
  stopAgencies: string[];
  stopAgencyFilter: string | null;
  setStopAgencyFilter: React.Dispatch<React.SetStateAction<string | null>>;
  filteredStopRoutes: StopRoute[];
  /** Every route at the stop, before the agency filter: each agency pill counts its own routes from these, so picking one
   *  never turns the others' counts to 0 (CIV-3320). */
  stopRoutes: StopRoute[];
  /** No route is listed because the buses that come pick no one up here (CIV-6818: their trips end at the stop). */
  noPickups?: boolean;
  period: TimePeriod;
  /** The day the card's routes were built for, named in the empty state when none run that day. */
  day?: string;
  nearbyConnections: NearbyConnection[];
  /** Live arrivals lookup — set when the stop belongs to a live-capable agency. */
  liveStop?: { slug: string; stopId: string; lat: number; lon: number } | null;
  /** CIV-6221: the agencies (slugs) whose times at this stop are all ones Atlas worked out; their rows' clock times read "about". */
  estimatedAgencies?: ReadonlySet<string>;
  /** The map hover for the destination rows (CIV-918). */
  hoveredBranch?: HoveredBranch | null;
  setHoveredBranch?: (branch: HoveredBranch | null) => void;
  /** A research mode's own section after "Nearby routes" (Bustang connections, CIV-101); the regular map passes none. */
  extra?: React.ReactNode;
}

/** The stop card's route order: most frequent first, then by number (one rule for the list and the agency order). */
function sortStopRoutes(routes: readonly StopRoute[], period: TimePeriod): StopRoute[] {
  return routes
    .map(route => ({ route, headway: stopRouteBestHeadway(route.branches, period) }))
    .sort((a, b) => compareHeadwayThenNumber(
      { headway: a.headway, shortName: a.route.shortName, longName: a.route.longName },
      { headway: b.headway, shortName: b.route.shortName, longName: b.route.longName },
    ))
    .map(({ route }) => route);
}

export const StopCard: React.FC<StopCardProps> = ({
  currentStop,
  back,
  setSelectedStop,
  setSelectedRoute,
  stopAgencies,
  stopAgencyFilter,
  setStopAgencyFilter,
  filteredStopRoutes,
  stopRoutes,
  noPickups,
  period,
  day,
  nearbyConnections,
  liveStop,
  estimatedAgencies,
  hoveredBranch,
  setHoveredBranch,
  extra,
}) => {
  const reportRef = React.useRef<CardReportButtonHandle>(null);
  const openRoute = (rKey: string) => {
    setHoveredBranch?.(null);
    setSelectedStop(null);
    setSelectedRoute(rKey);
  };

  const sortedRoutes = useMemo(() => sortStopRoutes(filteredStopRoutes, period), [filteredStopRoutes, period]);
  // CIV-3320 (Ryan picked 4b, 2026-11-30): at a stop served by more than one agency, the routes sit under a heading per
  // agency. Headings and pills share one order: the order the whole stop's sorted list first meets each agency (its most
  // frequent route first), so the pills read in the order the card scrolls, filtered or not.
  const grouped = stopAgencies.length > 1;
  const agencyOrder = useMemo(() => {
    const order: string[] = [];
    for (const r of sortStopRoutes(stopRoutes, period)) if (!order.includes(r.agencyName)) order.push(r.agencyName);
    for (const name of stopAgencies) if (!order.includes(name)) order.push(name);
    return order;
  }, [stopRoutes, stopAgencies, period]);
  const agencyGroups = useMemo(
    () => agencyOrder.map(name => ({ name, routes: sortedRoutes.filter(r => r.agencyName === name) })).filter(g => g.routes.length > 0),
    [agencyOrder, sortedRoutes],
  );
  const agencyPills = useMemo(
    () => agencyOrder.filter(name => stopAgencies.includes(name)).map(name => ({ key: name, label: name, count: stopRoutes.filter(r => r.agencyName === name && stopRouteListed(r, currentStop.stopName)).length })),
    // CIV-5456: the pill counts the routes the card lists (MiWay Kipling Platform 11 counted 13 and listed 12: an express whose only
    // row ends at this station has no row here).
    [agencyOrder, stopAgencies, stopRoutes, currentStop.stopName],
  );
  const stopPeriod = period !== 'all' ? TIME_PERIODS.find(p => p.key === period) : undefined;

  return (
    <SidebarCardShell>
      {/* CIV-3326 (Ryan picked 1, 2026-12-03: "the route has the direction not the stop"): the header is the stop name and agency
          only; each route row says where its buses go. The report still names the direction. */}
      <SidebarCardHeaderBlock>
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <CardBackLink onClick={back?.onClick ?? (() => setSelectedStop(null))}>{back?.to ?? BACK_TO_MAP_LABEL}</CardBackLink>
            {stopAgencies.length === 1 ? (
              <FlaggableValue reason={REPORT_REASON.stop} reportRef={reportRef} className="block w-full text-left">
                <SidebarCardHeader
                  eyebrow={back?.namesAgency || back?.to === stopAgencies[0] ? null : stopAgencies[0]}
                  title={nameCase(currentStop.stopName, 'stop')}
                  titleClamp
                />
              </FlaggableValue>
            ) : (
              <>
                <FlaggableValue reason={REPORT_REASON.stop} reportRef={reportRef} className="block w-full text-left">
                  <SidebarCardHeader
                    title={nameCase(currentStop.stopName, 'stop')}
                    titleClamp
                  />
                </FlaggableValue>
                {/* CIV-3320: the agency filter is the agency card's filter pills, on one row that scrolls sideways. */}
                <ModeFilterPillRow filters={agencyPills} selected={stopAgencyFilter} onSelect={setStopAgencyFilter} scroll />
              </>
            )}
          </div>
          <CardReportButton
            ref={reportRef}
            title={`Stop issue: ${nameCase(currentStop.stopName, 'stop')}`}
            details={reportDetails([
              ['Stop', `${nameCase(currentStop.stopName, 'stop')}${currentStop.direction ? ` — ${currentStop.direction}` : ''}`],
              ['Agencies', stopAgencies.join(', ') || 'Unknown'],
              ['Period', period],
            ])}
            showLiveReason={!!liveStop}
            excludeReasons={[REPORT_REASON.line]}
          />
        </div>
      </SidebarCardHeaderBlock>

      <SidebarCardList>
        {(grouped ? agencyGroups : [{ name: '', routes: sortedRoutes }]).map(group => {
          const rows = group.routes.map(route => route.noNumber ? (
          // #1278: the stop's own route with trips here but no number in the period: the route card's own words.
          <CardSummaryRow
            key={route.shortName}
            label={<RouteRowName shortName={route.label.primary} name={route.label.secondary} />}
            onClick={() => openRoute(route.noNumber!.rKey)}
            // CIV-3421 (Ryan: "Why is it left justified"): the words sit in the value column, bold, like "every 29 min until 8:04 PM".
            text={route.noNumber.text}
          />
        ) : (
          <StopRouteGroup
            key={route.shortName}
            shortName={route.shortName}
            label={route.label}
            longName={route.longName}
            branches={route.branches}
            stopName={currentStop.stopName}
            period={period}
            onOpenRoute={openRoute}
            hoveredBranch={hoveredBranch}
            setHoveredBranch={setHoveredBranch}
            estimatedTimes={!!route.agencySlug && !!estimatedAgencies?.has(route.agencySlug)}
          />
          ));
          return group.name
            ? <SidebarCardSection key={group.name} label={group.name}>{rows}</SidebarCardSection>
            : <React.Fragment key="all">{rows}</React.Fragment>;
        })}
        {/* N35 (Ryan): none of the stop's routes run in the chosen time of day, or that day at all. stopRoutes is
            before the agency pill, so a pill filtering every route out never reads as no service that day. */}
        {sortedRoutes.length === 0 && stopRoutes.length === 0 && (stopPeriod || day) && (
          <div className="-mx-4"><PanelEmpty>{stopPeriod
            ? (noPickups ? stopNoPickupsNotice : stopNoRoutesNotice)(formatPeriodRangeLong(stopPeriod.startHour, stopPeriod.endHour))
            : stopNoRoutesOnDayNotice(day!)}</PanelEmpty></div>
        )}
      </SidebarCardList>

      {nearbyConnections.length > 0 && (
        <SidebarCardSection label={NEARBY_ROUTES_LABEL}>
          {nearbyConnections.map(({ rKey, label: route, headway, sharedHeadway, wideRange, colorHeadway, edgeText, estimated, tripsText, nearestStopName, distanceMeters }) => {
            // Hovering shows the whole route on the map, as the stop's own route lines do (CIV-1053).
            const hovered = !!hoveredBranch && hoveredBranch.routeKey === rKey && hoveredBranch.directionId == null;
            return (
              <CardDirectionRow
                key={rKey}
                label={route.text}
                routeName={{ shortName: route.primary, name: route.secondary }}
                // "Moody Center", not the feed's "MOODY CENTER"; a feed's own mixed case stays as written (CIV-935).
                // The stop name shortens; the distance always shows (#1154).
                subLabel={nameCase(nearestStopName, 'stop')}
                subLabelTrailing={` · ${metresText(distanceMeters)} away`}
                subLabelWeight="medium"
                headway={headway ?? undefined}
                colorHeadway={colorHeadway}
                // CIV-3338: a route that runs in the period with no number reads "Irregular", as every list does ("61, 68 and ONTC").
                limited={headway == null}
                limitedLabel={routeListNoNumberText({ tripsText })}
                headwayLabel={headway != null ? listEdgeText(edgeText, estimated) ?? routeListHeadwayText(headway, sharedHeadway, false, { wideRange }) : undefined}
                onClick={() => openRoute(rKey)}
                {...(setHoveredBranch ? {
                  onHoverStart: () => setHoveredBranch({ routeKey: rKey }),
                  onHoverEnd: () => setHoveredBranch(null),
                  branchHovered: hovered,
                  branchDimmed: !!hoveredBranch && !hovered,
                } : {})}
              />
            );
          })}
        </SidebarCardSection>
      )}
      {extra}
    </SidebarCardShell>
  );
};
