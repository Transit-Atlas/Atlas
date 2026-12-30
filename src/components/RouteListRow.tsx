import React from 'react';
import { CARD_ROUTE_ROW_INSET, LIST_ROW_DIM, LIST_ROW_PRIMARY, PANEL_SECTION_HEAD_TEXT, SELECTION_ACTIVE_TEXT } from '../styles';
import ListRow from './ui/ListRow';
import RouteRowName from './RouteRowName';

interface RouteListRowProps {
  shortName: string;
  name?: string;
  /** Extra line rendered under the primary text (non-stacked mode only); `right` stays the trailing accessory (chevron, stat, etc). */
  subtitle?: React.ReactNode;
  right?: React.ReactNode;  // stats, chevron, headway — caller decides
  onClick?: () => void;
  /** Not clickable (e.g. a route the list cannot open). */
  disabled?: boolean;
  onHoverChange?: (hovered: boolean) => void;
  selected?: boolean;
  stacked?: boolean;
  /** Route lists are spaced, with no line between rows (CIV-922); 'divided' keeps the hairline. */
  variant?: 'divided' | 'spaced';
  className?: string;
  /** A colour dot before the name (the route chooser's frequency tier colour). */
  dotColor?: string;
}

export default function RouteListRow({
  shortName,
  name,
  subtitle,
  right,
  onClick,
  disabled,
  onHoverChange,
  selected = false,
  stacked = false,
  variant = 'spaced',
  className,
  dotColor,
}: RouteListRowProps) {
  // CIV-4607: a row that unmounts under the pointer gets no mouseleave, so its hover would stay on (a search result
  // hovered while the query is cleared left every map line faded with nothing selected). Unmounting ends the hover.
  const hovered = React.useRef(false);
  const latestOnHoverChange = React.useRef(onHoverChange);
  latestOnHoverChange.current = onHoverChange;
  React.useEffect(() => () => {
    if (hovered.current) latestOnHoverChange.current?.(false);
  }, []);
  const setHovered = (h: boolean) => {
    hovered.current = h;
    onHoverChange?.(h);
  };
  const fullName = name && name !== shortName ? `${shortName} ${name}` : shortName;
  const text = (
    <p className={`${LIST_ROW_PRIMARY} line-clamp-2 break-words ${selected ? SELECTION_ACTIVE_TEXT : ''}`} title={fullName}>
      {/* text-xs on the name keeps search's row height exactly as it was (its line box is 16px, the label's 15px). */}
      <RouteRowName shortName={shortName} name={name} nameClassName="text-xs" />
    </p>
  );
  // With a subtitle too (CIV-2003, Studio's Schedules), the dot sits on the name's first line and the subtitle lines up
  // under the name; a row with only a dot is unchanged.
  const label = dotColor ? (
    <div className={`flex ${subtitle ? 'items-start' : 'items-center'} gap-2 min-w-0`}>
      <RowDot color={dotColor} className={`shrink-0${subtitle ? ' mt-0.5' : ''}`} />
      {text}
    </div>
  ) : text;
  const sub = subtitle && dotColor ? <div className="pl-4">{subtitle}</div> : subtitle;
  return (
    <ListRow
      variant={variant === 'spaced' ? 'spaced' : 'divided'}
      selected={selected}
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={onHoverChange ? () => setHovered(true) : undefined}
      onMouseLeave={onHoverChange ? () => setHovered(false) : undefined}
      className={`${stacked || subtitle ? 'items-start' : ''} ${stacked ? '' : 'narrow-large-text:flex-wrap narrow-large-text:gap-y-1'} ${className ?? ''}`.trim()}
    >
      {stacked ? (
        <div className="min-w-0 flex-1">
          {label}
          {right}
        </div>
      ) : (
        <>
          {/* CIV-7578: at very large text the figure goes under the name when both don't fit; a lone chevron stays beside it. */}
          <div className="min-w-0 flex-1 narrow-large-text:basis-28">
            {label}
            {sub}
          </div>
          {right}
        </>
      )}
    </ListRow>
  );
}

/** A route row's colour dot: before the name, or before a figure in RouteListColumns. */
function RowDot({ color, className }: { color: string; className: string }) {
  return <span className={`w-2 h-2 rounded-full ${className}`} style={{ background: color }} />;
}

/** One figure cell in RouteListColumns: the figure, and a short note under it in the dim row style. */
export interface RouteListCell {
  main: React.ReactNode;
  note?: React.ReactNode;
  /** A colour dot before the figure, as the route rows' dot (Studio's Schedules: the change colour by the newer figure, CIV-2057). */
  dot?: string;
}

/**
 * Figures in fixed columns at a route row's right end, as `right` (CIV-2003: Studio's Schedules, one column per compared
 * date). RouteListHeader names the columns with the same widths, so each figure sits under its heading.
 * `notesBelow`: each cell's note runs on a line of its own under the columns, led by that column's name ("Oct 21 until
 * 12:59 AM, then every 26 min"), across the free width instead of wrapping inside its narrow column (CIV-3175).
 */
export function RouteListColumns({ cells, notesBelow }: { cells: readonly RouteListCell[]; notesBelow?: readonly React.ReactNode[] }) {
  const grid = (
    <span className="grid shrink-0 gap-x-2 text-right text-xs" style={{ gridTemplateColumns: `repeat(${cells.length}, 5.25rem)` }}>
      {cells.map((c, i) => (
        <span key={i}>
          <span className="block whitespace-nowrap">
            {c.dot && <RowDot color={c.dot} className="inline-block mr-1 align-middle" />}
            {c.main}
          </span>
          {/* #1746: a long note ("until 8:07 PM, then every 9 min") wraps inside its column instead of running into the next or being cut off. */}
          {c.note && !notesBelow && <span className={`block text-balance ${LIST_ROW_DIM}`}>{c.note}</span>}
        </span>
      ))}
    </span>
  );
  if (!notesBelow || !cells.some(c => c.note)) return grid;
  return (
    <span className="flex flex-col items-end">
      {grid}
      {cells.map((c, i) => c.note && <span key={i} className={`block text-right ${LIST_ROW_DIM}`}>{notesBelow[i]} {c.note}</span>)}
    </span>
  );
}

/** The heading row over a list of route rows with RouteListColumns (Studio's Schedules, CardRouteList): the list's name, then
 *  each column's, at the rows' side padding so each heading sits over its figures (CIV-2057). */
export function RouteListHeader({ label, columns }: { label: React.ReactNode; columns: readonly React.ReactNode[] }) {
  return (
    <div className={`${CARD_ROUTE_ROW_INSET} ${PANEL_SECTION_HEAD_TEXT} flex items-end justify-between gap-2`}>
      <span>{label}</span>
      <RouteListColumns cells={columns.map(main => ({ main }))} />
    </div>
  );
}
