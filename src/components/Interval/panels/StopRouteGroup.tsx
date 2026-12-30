import { isLivePollingRoute } from '../../../utils/livePolling';
import RouteRowName from '../../RouteRowName';
import type { HoveredBranch, TimePeriod } from '../../../hooks/useIntervalStats';
import CardFigureRow from '../CardFigureRow';
import {
  CardSummaryRow,
  SidebarCardListRows,
} from '../cardUi';
import { stopRouteLines } from '../../../../shared/stopCardLines';
import type { StopBranch } from '../../../../shared/stopRoutes';
import type { RouteLabel } from '../../../../shared/routeFacts';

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
  // Destinations ordered by direction, with no line between directions and no direction headings (CIV-918). The lines and their
  // words are decided once, for the card and for the dry-run compare (shared/stopCardLines.ts, CIV-7684).
  const lines = stopRouteLines({ shortName, longName, branches, stopName, period, estimatedTimes });

  if (lines.length === 0) return null;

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
        {lines.map(line => {
          const { branch, directionId } = line;
          const headsign = branch?.headsign ?? undefined;
          const hovered = !!hoveredBranch && hoveredBranch.routeKey === (branch?.rKey ?? rKey) && hoveredBranch.directionId === directionId
            && (branch ? hoveredBranch.headsign === headsign : hoveredBranch.headsign == null);
          return (
            <CardFigureRow
              key={branch ? `${branch.rKey}::${directionId}::${branch.headsign ?? ''}` : `${rKey}::${directionId}::shared`}
              label={line.label}
              labelWeight={branch ? 'regular' : 'bold'}
              headway={line.headway ?? undefined}
              trunkHeadway={line.low}
              headwayLabel={line.headwayLabel}
              limited={line.limited}
              limitedLabel={line.limitedLabel}
              live={!!branch && live}
              estimatedTimes={line.estimated}
              onClick={() => onOpenRoute(branch?.rKey ?? rKey)}
              {...(setHoveredBranch && (!branch || branch.headsign) ? {
                onHoverStart: () => setHoveredBranch({ routeKey: branch?.rKey ?? rKey, directionId, ...(branch ? { headsign } : {}) }),
                onHoverEnd: () => setHoveredBranch(null),
                branchHovered: hovered,
                branchDimmed: !!hoveredBranch && !hovered && !routeHovered,
              } : {})}
            />
          );
        })}
      </SidebarCardListRows>
    </div>
  );
}
