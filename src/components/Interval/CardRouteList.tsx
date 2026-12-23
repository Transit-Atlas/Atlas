import type React from 'react';
import CardDirectionRow from './RouteDirectionRow';
import type { EstimatedTimes } from './cardUi/estimatedTimes';
import { CARD_ROUTE_ROW_INSET, HOVER_TRANSITION } from '../../styles';
import type { routeLabels } from '../../../shared/format';

export interface CardRouteListRow {
  key: string;
  /** The route's label parts from `routeLabels`: the row draws them as "**504** King" (CIV-928). */
  route: Pick<ReturnType<typeof routeLabels>, 'primary' | 'secondary'>;
  headway?: number;
  headwayLabel?: string;
  /** The label's clock times Atlas worked out, marked "about" (CIV-6903). */
  estimatedTimes?: EstimatedTimes;
  /** A fixed dot colour for the headway (the Night list's night shades, CIV-1329). */
  dotColor?: string;
  /** The number the dot is coloured by, where slower than `headway` (CIV-1447). */
  colorHeadway?: number;
  limited?: boolean;
  limitedLabel?: string;
  subLabel?: string;
  live?: boolean;
  /** A short note after the frequency (History: the change from the previous snapshot, "+10"), with its colour. */
  headwaySuffix?: string;
  headwaySuffixTone?: 'dim' | 'negative' | 'positive';
  /** A short note at the end of the name line (Studio's Schedules: the time of day, CIV-2057). */
  nameNote?: string;
  /** Any other figure at the row's right end, in place of a frequency (Studio's Schedules: a column per date, RouteListColumns). */
  value?: React.ReactNode;
  /** A route the list cannot open (Night: a route with no id); the row is not clickable. */
  disabled?: boolean;
}

/**
 * The route rows of a list card: the agency card's routes, History's agency view and the Night list draw
 * them with this one component, so their spacing, hover, name and headway badge never drift apart.
 */
export default function CardRouteList({ rows, onSelect, dimmed = false }: {
  rows: readonly CardRouteListRow[];
  onSelect: (key: string) => void;
  dimmed?: boolean;
}) {
  return (
    <div className="py-1">
      {rows.map(row => (
        <div key={row.key} className={`${CARD_ROUTE_ROW_INSET} py-1 ${HOVER_TRANSITION} ${row.disabled ? '' : 'hover:bg-[var(--bg-btn-hover)]'}`}>
          <CardDirectionRow
            label={row.route.secondary ? `${row.route.primary} ${row.route.secondary}` : row.route.primary}
            routeName={{ shortName: row.route.primary, name: row.route.secondary }}
            routeNameNote={row.nameNote}
            value={row.value}
            headway={row.headway}
            dotColor={row.dotColor}
            colorHeadway={row.colorHeadway}
            headwayLabel={row.headwayLabel}
            estimatedTimes={row.estimatedTimes}
            limited={row.limited}
            limitedLabel={row.limitedLabel}
            subLabel={row.subLabel}
            live={row.live}
            headwaySuffix={row.headwaySuffix}
            headwaySuffixTone={row.headwaySuffixTone}
            dimmed={dimmed}
            onClick={row.disabled ? undefined : () => onSelect(row.key)}
          />
        </div>
      ))}
    </div>
  );
}
