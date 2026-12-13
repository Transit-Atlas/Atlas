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
import type { ColorMode, RouteGroup } from './types';

interface Props {
  groups: RouteGroup[];
  selectedRoute: string | null;
  colorMode: ColorMode;
  multipleAgencies: boolean;
  agencies: Agency[];
  onRouteClick: (key: string) => void;
}

export function RouteGroupList({ groups, selectedRoute, colorMode, multipleAgencies, agencies, onRouteClick }: Props) {
  let lastSlug = '';
  let agencyHeaderIndex = 0;
  return <>{groups.map(g => {
    const key = buildRouteKey(g.agencySlug, g.routeShortName);
    const isSelected = selectedRoute === key;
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
          right={
            <div className="flex items-center gap-1.5 shrink-0 ml-3">
              <span className={`${LIST_ROW_DIM} shrink-0`}>{countOf(g.vehicles.length, 'vehicle')}</span>
              {statusLabel && (
                <span style={{ color: colors.border }} className="text-xs font-bold">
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
