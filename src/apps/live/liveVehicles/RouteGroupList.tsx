import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { Agency } from '../../../App';
import RouteListRow from '../../../components/RouteListRow';
import AgencyName from '../../../components/ui/AgencyName';
import AgencyGroupHeader from '../../../components/ui/AgencyGroupHeader';
import { HOVER_TRANSITION, LIST_ROW_DIM } from '../../../styles';
import { getVehicleColors } from '../../../../shared/colors';
import { cleanRouteShortName, routeListCompanionName } from '../../../../shared/format';
import { agencyNameBySlug } from '../../../../shared/agencyName';
import { buildRouteKey } from '../../../../shared/routeKey';
import { countOf } from '../../../../shared/overflowText';
import { liveApartText, type LiveRowGap } from '../../../../shared/liveWording';
import { HeadwayBadge } from '../../../components/Interval/cardUi';
import { liveDotMinutes } from '../../../utils/liveRowValue';
import type { ColorMode, RouteGroup } from './types';

interface Props {
  groups: RouteGroup[];
  selectedRoute: string | null;
  colorMode: ColorMode;
  multipleAgencies: boolean;
  agencies: Agency[];
  onRouteClick: (key: string) => void;
  /**
   * CIV-6089: each route's live spacing now (its slower direction's reading, keyed by its route key), shown instead of
   * its vehicle count, with the card row's dot. A route absent here (no reading) keeps showing its count, as before.
   */
  gaps?: ReadonlyMap<string, LiveRowGap>;
}

export function RouteGroupList({ groups, selectedRoute, colorMode, multipleAgencies, agencies, gaps, onRouteClick }: Props) {
  let lastSlug = '';
  let agencyHeaderIndex = 0;
  return <>{groups.map(g => {
    const key = buildRouteKey(g.agencySlug, g.routeShortName);
    const isSelected = selectedRoute === key;
    const gap = gaps?.get(key) ?? null;
    const colors = getVehicleColors(g.dominantStatus, colorMode);
    const statusLabel = g.lateCount > 0
      ? `${g.lateCount} late`
      : g.earlyCount > 0
        ? `${g.earlyCount} early`
        : null;

    const showAgencyHeader = multipleAgencies && g.agencySlug !== lastSlug;
    lastSlug = g.agencySlug;
    // CIV-2042 (Ryan: a small "TTC" heading above the TTC routes and "MBTA" above Boston's): the short name.
    const agencyName = agencyNameBySlug(agencies, g.agencySlug);

    return (
      <React.Fragment key={key}>
        {showAgencyHeader && (
          <AgencyGroupHeader rule={agencyHeaderIndex++ > 0 ? 'above' : 'below'}>
            <AgencyName primary={agencyName} />
          </AgencyGroupHeader>
        )}
        <RouteListRow
          shortName={cleanRouteShortName(g.routeShortName)}
          name={routeListCompanionName(g.displayName, g.routeShortName)}
          selected={isSelected}
          onClick={() => onRouteClick(key)}
          variant="spaced"
          singleLine
          right={
            <div className="flex items-center gap-1.5 shrink-0 ml-3">
              {gap
                ? <HeadwayBadge headway={liveDotMinutes(gap)} colorHeadway={liveDotMinutes(gap)} label={liveApartText(gap)} />
                : <span className={`${LIST_ROW_DIM} shrink-0`}>{countOf(g.vehicles.length, 'vehicle')}</span>}
              {statusLabel && (
                <span style={{ color: colors.border }} className="text-xs font-bold whitespace-nowrap">
                  · {statusLabel}
                </span>
              )}
              <ChevronRight className={`w-3 h-3 text-[var(--text-dim)] group-hover:text-[var(--accent)] ${HOVER_TRANSITION} shrink-0`} />
            </div>
          }
        />
      </React.Fragment>
    );
  })}</>;
}
