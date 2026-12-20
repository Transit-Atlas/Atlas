import { isLivePollingRoute } from '../../../utils/livePolling';
import { stopBranchLabel } from './stopRouteListed';
import RouteRowName from '../../RouteRowName';
import type { HoveredBranch, TimePeriod } from '../../../hooks/useIntervalStats';
import CardFigureRow from '../CardFigureRow';
import {
  CardSummaryRow,
  SidebarCardListRows,
} from '../cardUi';
import { stopRouteLineHeadway, stopRowHeadway, stopRowRangeLow, type StopBranch } from '../../../../shared/stopRoutes';
import type { RouteLabel } from '../../../../shared/routeFacts';
import { noNumberRowLabel, SHARED_STRETCH_LABEL } from '../../../../shared/noticeCopy';

interface Props {
  shortName: string;
  /** What the row shows (route facts' label, CIV-984); the short name is only the route's identity. */
  label: RouteLabel;
  longName: string;
  branches: StopBranch[];
  /** The stop the card reads (CIV-4392): a destination naming it is a loop back here. */
  stopName?: string;
  period: TimePeriod;
  onOpenRoute: (rKey: string) => void;
  /** The map hover (CIV-918): a destination row shows its route and direction on the map. */
  hoveredBranch?: HoveredBranch | null;
  setHoveredBranch?: (branch: HoveredBranch | null) => void;
  /** CIV-6221: every time at the stop is one Atlas worked out (the fallback where a row names no times of its own): the rows' clock times all read "about" with an explanation. A row's own estimatedMinutes name exactly its times. */
  estimatedTimes?: boolean;
}

/** One route at a stop: its name, then each destination as a route card row (CIV-918). */
export default function StopRouteGroup({
  shortName,
  label,
  longName,
  branches,
  stopName,
  period,
  onOpenRoute,
  hoveredBranch = null,
  setHoveredBranch,
  estimatedTimes = false,
}: Props) {
  const routeParts = label;
  // The list rule (CIV-928): "**504** King", not "504 — King".
  const routeLabel = <RouteRowName shortName={routeParts.primary} name={routeParts.secondary} />;
  const hasMultipleDirections = new Set(branches.map(b => b.directionId)).size > 1;

  // Destinations ordered by direction, with no line between directions and no direction headings (CIV-918).
  const mapped = branches
    .map(branch => ({
      ...branch,
      // CIV-5426: a row whose headsign names no place goes toward its end stop (shared/stopRoutes.ts endStopName), never dropped.
      label: stopBranchLabel(branch, { shortName, longName, stopName }, hasMultipleDirections),
      // #934: part-period wording replaces the number. The row value never overstates (stopRowHeadway).
      hw: stopRowHeadway(branch, period),
      // #1667: the low end of a range where patterns share the stop unevenly (every 11–21).
      shownLow: stopRowRangeLow(branch, period),
    }))
    .filter(item => item.label);
  // CIV-5720: a card never leads with a row that has no figure ("no figure, 1 trip") while another direction has one: a
  // direction with a figure in the period comes first, then by direction id. Within a direction, rows with a figure
  // already come first (shared/stopRoutes.ts sorts by value, no figure last).
  const hasFigure = (item: (typeof mapped)[number]) => item.hw != null || !!item.overnightCard || period === 'all';
  const figuredDirections = new Set(mapped.filter(hasFigure).map(item => item.directionId));
  const items = mapped.sort((a, b) =>
    Number(figuredDirections.has(b.directionId)) - Number(figuredDirections.has(a.directionId)) || a.directionId - b.directionId);
  // CIV-1078: where a direction's destinations share the stop, the route card's "Shared stretch" row carries their
  // combined value above that direction's rows (stopRouteLineHeadway: only where it is better than every destination).
  // A row with no number for the period (CIV-3966), and whether it reads its trips rather than the no-number word.
  const noFigure = (item: (typeof items)[number]) => item.hw == null && !item.overnightCard && period !== 'all';
  const showsTrips = (item: (typeof items)[number]) => item.periodText == null && noFigure(item) && item.tripsText != null && item.tripsText !== noNumberRowLabel({ nightView: false });
  const directionIds = [...new Set(items.map(item => item.directionId))];
  // A direction with one destination has no branches to combine: no shared row there, as on the route card.
  const sharedByDirection = new Map(directionIds.map(dirId => {
    const rows = items.filter(item => item.directionId === dirId);
    return [dirId, rows.length > 1 ? stopRouteLineHeadway(rows, period) : null];
  }));
  // CIV-1251 row 8: a shared stretch that starts late or ends early gives its own words ("every 15 min from 8:07 AM").
  const sharedEdgeByDirection = new Map(directionIds.map(dirId => [dirId, items.find(item => item.directionId === dirId)?.sharedEdge]));

  if (items.length === 0) return null;

  const rKey = branches[0]?.rKey ?? '';
  const slug = rKey.split('::')[0] ?? '';
  // The route line shows the whole route on the map (CIV-1053); a row of another route fades.
  const routeHovered = !!hoveredBranch && hoveredBranch.routeKey === rKey && hoveredBranch.directionId == null;
  const otherRouteHovered = !!hoveredBranch && hoveredBranch.routeKey !== rKey;
  const live = isLivePollingRoute(slug, shortName);

  // The route card's rows (CIV-918): every destination has its own frequency on its first line, and
  // hovering one shows that route and direction on the map.
  return (
    <div>
      <CardSummaryRow
        label={routeLabel}
        onClick={() => onOpenRoute(rKey)}
        {...(setHoveredBranch ? {
          onHoverStart: () => setHoveredBranch({ routeKey: rKey }),
          onHoverEnd: () => setHoveredBranch(null),
          dimmed: otherRouteHovered,
        } : {})}
      />
      <SidebarCardListRows className="space-y-1 mt-0.5">
        {items.flatMap((item, i) => {
          const sharedEdge = sharedEdgeByDirection.get(item.directionId);
          const sharedHeadway = sharedEdge?.every ?? sharedByDirection.get(item.directionId);
          const sharedHovered = !!hoveredBranch && hoveredBranch.routeKey === rKey
            && hoveredBranch.directionId === item.directionId && hoveredBranch.headsign == null;
          // The direction's first row: the shared row goes above it, as on the route card (CIV-937).
          const sharedRow = sharedHeadway != null && items[i - 1]?.directionId !== item.directionId ? [
            <CardFigureRow
              key={`${rKey}::${item.directionId}::shared`}
              label={SHARED_STRETCH_LABEL}
              headway={sharedHeadway}
              headwayLabel={sharedEdge?.text}
              estimatedTimes={sharedEdge?.estimated ?? estimatedTimes}
              onClick={() => onOpenRoute(rKey)}
              {...(setHoveredBranch ? {
                onHoverStart: () => setHoveredBranch({ routeKey: rKey, directionId: item.directionId }),
                onHoverEnd: () => setHoveredBranch(null),
                branchHovered: sharedHovered,
                branchDimmed: !!hoveredBranch && !sharedHovered && !routeHovered,
              } : {})}
            />,
          ] : [];
          const hovered = !!hoveredBranch && hoveredBranch.routeKey === item.rKey
            && hoveredBranch.directionId === item.directionId && hoveredBranch.headsign === (item.headsign ?? undefined);
          return [...sharedRow, (
            <CardFigureRow
              key={`${item.rKey}::${item.directionId}::${item.headsign ?? ''}`}
              label={item.label}
              labelWeight="regular"
              headway={item.hw ?? undefined}
              trunkHeadway={item.shownLow}
              // CIV-3966: a row with no number for the period (the stop has no figure of its own then) reads its trips and their
              // hours ("2 trips from 9–11 AM"; Ryan 2026-12-04 picked 1), or the card's "Irregular" (CIV-3136) where it has no trips
              // by hour; never a blank. Overnight rows keep the route card's Overnight reading.
              limited={item.periodText != null || noFigure(item)}
              limitedLabel={item.periodText ?? (showsTrips(item) ? item.tripsText : noNumberRowLabel({ nightView: false }))}
              live={live}
              estimatedTimes={item.estimatedMinutes ?? estimatedTimes}
              onClick={() => onOpenRoute(item.rKey)}
              {...(setHoveredBranch && item.headsign ? {
                onHoverStart: () => setHoveredBranch({ routeKey: item.rKey, directionId: item.directionId, headsign: item.headsign ?? undefined }),
                onHoverEnd: () => setHoveredBranch(null),
                branchHovered: hovered,
                branchDimmed: !!hoveredBranch && !hovered && !routeHovered,
              } : {})}
            />
          )];
        })}
      </SidebarCardListRows>
    </div>
  );
}
