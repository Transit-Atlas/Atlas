import { Fragment, type ReactNode } from 'react';
import CardDirectionRow from '../../../components/Interval/RouteDirectionRow';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { formatBranchLabel } from '../../../../shared/format';
import { directionSummary } from './directionSummary';

/**
 * Destinations with vehicles that none of the route card's own rows carries, one row each, with the open one's vehicles
 * listed under it. The one drawing for Live's card and Studio's (CIV-6304).
 */
export function LiveDestinationRows({ groups, modeWord, routeShortName, routeLongName, openRow, onToggle, vehicleList }: {
  groups: readonly (readonly [string, LiveVehicle[]])[];
  modeWord: string;
  routeShortName: string;
  routeLongName: string;
  openRow: string | null;
  onToggle: (key: string) => void;
  vehicleList: ReactNode;
}) {
  return <>{groups.map(([key, vehicles]) => (
    <Fragment key={`live:${key}`}>
      <CardDirectionRow labelWeight="regular" label={formatBranchLabel(key, routeShortName, routeLongName)} labelEnd={directionSummary(vehicles, modeWord)} onClick={() => onToggle(key)} chevron />
      {openRow === key && vehicleList}
    </Fragment>
  ))}</>;
}
