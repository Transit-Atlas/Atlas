import { countText } from '../../../shared/numberText';
import type { Key, ReactNode } from 'react';
import { withCount } from './chartCategories';
import { ACTIVE_BG, CHART_COUNT, CHART_TEXT, FADED_OPACITY, useActivePart } from './useActivePart';
import { HOVER_TRANSITION } from '../../styles';

/** One bar of a research bar chart: its name, its count and its fill. */
export interface RankedBar {
  key: Key;
  label: ReactNode;
  value: number;
  /** The bar's fill (a colour, or a pattern such as stripes for "not found"). */
  fill: string;
  /** What the bar is, as one sentence (its accessible name). */
  sentence: string;
  /** Text under the row, in the bar's column and ending at its right edge (under the name too on a phone, where that column is
   *  too narrow for it). Outside the row's button, so it can hold something to open. */
  under?: ReactNode;
}

/**
 * The Frequent service story's bar chart: a name, a rounded bar on a shared track and the count, one row per bar. It picks a
 * bar the split bar's way (useActivePart): hovering, focusing or tapping a row fades the other bars and highlights its name,
 * and the names and counts use the split bar legend's text (CategorySpark, SplitBar).
 */
export default function RankedBars({ bars: allBars, max, label, details, defaultKey = null, keepEmpty = false, labelWidth = '4.5rem' }: {
  bars: readonly RankedBar[];
  /** The value a full-width bar stands for (shared when two charts sit on one scale). */
  max: number;
  /** The chart's accessible name. */
  label: string;
  /** The id of the chart's table for screen readers (ChartTableDetails), linked with aria-details. */
  details?: string;
  /** The bar highlighted while nothing is hovered, focused or tapped. */
  defaultKey?: Key | null;
  /** Keep bars with no count (chartCategories: only where the empty bar is the point). */
  keepEmpty?: boolean;
  /** The name column's width (CSS length); wider for long names such as page addresses. */
  labelWidth?: string;
}) {
  const bars = withCount(allBars, keepEmpty);
  const { active, clear, faded, partEvents } = useActivePart(defaultKey);
  const gridTemplateColumns = `${labelWidth} 1fr 3rem`;
  return (
    <div role="group" aria-label={label} aria-details={details} className="space-y-3 select-none" onMouseLeave={clear}>
      {bars.map(bar => (
        <div key={bar.key}>
          <button
            type="button"
            aria-label={bar.sentence}
            {...partEvents(bar.key)}
            style={{ gridTemplateColumns }}
            className={`grid w-full items-center gap-3 rounded-sm border-0 bg-transparent p-0 text-left outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${CHART_TEXT}`}
          >
            <span>
              <span data-active={active === bar.key ? 'true' : undefined} className={`-mx-1.5 inline-block rounded-md px-1.5 py-0.5 leading-4 ${HOVER_TRANSITION}`}
                style={active === bar.key ? { background: ACTIVE_BG } : undefined}>{bar.label}</span>
            </span>
            <span className="block h-3 overflow-hidden rounded-full bg-[var(--bg-stat)]" aria-hidden="true">
              <span className="block h-full rounded-full opacity-90 transition-opacity"
                style={{ width: `${(bar.value / max) * 100}%`, background: bar.fill, opacity: faded(bar.key) ? FADED_OPACITY : undefined }} />
            </span>
            <span className={`text-right ${CHART_COUNT}`}>{countText(bar.value)}</span>
          </button>
          {/* CIV-7303 (Ryan: "the choices could be right aligned under the bar nstead of left aligned like they are here"). */}
          {bar.under && (
            <div style={{ gridTemplateColumns }} className={`mt-1 grid gap-x-3 ${CHART_TEXT}`}>
              <div className="col-span-2 min-w-0 text-right sm:col-span-1 sm:col-start-2">{bar.under}</div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
