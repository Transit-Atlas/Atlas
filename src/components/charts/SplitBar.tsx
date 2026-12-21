import type { Key, ReactNode } from 'react';
import LegendItem from '../ui/LegendItem';
import { withCount } from './chartCategories';
import { ACTIVE_BG, CHART_TEXT, FADED_OPACITY, useActivePart } from './useActivePart';
import { CURSOR_POINTER, HOVER_TRANSITION } from '../../styles';

/** One part of a split bar: its count, fill, a sentence for screen readers and its legend words. */
export interface SplitBarSegment {
  key: Key;
  value: number;
  /** A colour, or a pattern such as stripes for "not found". */
  fill: string;
  /** What the part is, as one sentence (the segment's and legend item's accessible name). */
  sentence: string;
  /** The legend item's words after its swatch. */
  legend: ReactNode;
}

/**
 * One long bar split into parts by count, with a short wrapping legend under it (the agency and area pages' weekday
 * frequency bar, the Free child fares page). Hovering, focusing or tapping a part highlights its legend item and fades the
 * other parts; the legend items do the same in reverse. Parts with no count are left out.
 */
export default function SplitBar({ segments, label, trailing, onPick, titles = false, className = 'mt-5' }: {
  segments: readonly SplitBarSegment[];
  /** The bar's accessible name. */
  label: string;
  /** Beside the legend, at its right on wide screens (a link). */
  trailing?: ReactNode;
  /** CIV-2182: a click on a part or its legend item also picks it (Studio Schedules' summary opens that part's routes). */
  onPick?: (key: Key) => void;
  /** CIV-5808: each part and legend item also shows its sentence on mouse hover (exact numbers on the analytics page). */
  titles?: boolean;
  /** The space above the bar; a bar in a list of bars sets its own. */
  className?: string;
}) {
  const { active, clear, faded, partEvents: hoverEvents } = useActivePart();
  const partEvents = (key: Key) => { const e = hoverEvents(key); return onPick ? { ...e, onClick: () => { e.onClick(); onPick(key); } } : e; };
  const shown = withCount(segments);
  if (shown.length === 0) return null;
  return (
    <div className={className}>
      <div onMouseLeave={clear}>
        <div role="group" aria-label={label} className="flex h-4 gap-0.5 overflow-hidden rounded-full">
          {shown.map(s => (
            <button key={s.key} type="button" aria-label={s.sentence} title={titles ? s.sentence : undefined} className="h-full min-w-1 border-0 p-0 outline-offset-2 transition-opacity"
              style={{ flexGrow: s.value, flexBasis: 0, background: s.fill, opacity: faded(s.key) ? FADED_OPACITY : 1 }}
              {...partEvents(s.key)} />
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <ul className={`flex flex-wrap gap-x-4 gap-y-1 ${CHART_TEXT}`}>
          {shown.map(s => (
            <li key={s.key} data-active={active === s.key ? 'true' : undefined}
              tabIndex={0} aria-label={s.sentence} title={titles ? s.sentence : undefined}
              className={`-mx-1.5 flex ${CURSOR_POINTER} select-none items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-0.5 outline-offset-2 ${HOVER_TRANSITION} focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]`}
              style={active === s.key ? { background: ACTIVE_BG } : undefined}
              {...partEvents(s.key)} onMouseLeave={clear}>
              <LegendItem color={s.fill}>{s.legend}</LegendItem>
            </li>
          ))}
        </ul>
        {trailing}
      </div>
    </div>
  );
}
