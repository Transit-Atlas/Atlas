import type React from 'react';
import { SPARKLINE_HOURS } from '../../../shared/config';
import { tripTimeBarHeight, type TripTimeSeries } from '../../utils/tripTime';
import type { AxisTick } from '../../../shared/hourChartModel';
import { CHART_HEADING } from '../../styles';
import { runTimeAmount } from '../../utils/headwayText';
import { TRIP_TIME_LABEL } from '../../../shared/liveWording';
import { FullDayPeriodBands } from './FullDayPeriodBands';

/**
 * The full-day chart's hour column row and bar shape (width and round ends); the trip-time strip
 * uses the same, so each of its bars sits under, and is as wide and round as, the bar above.
 * The bar takes 40% of its hour column (CIV-510; was 55%), but never less than the card chart's
 * 7px, so phones keep the card's bar width.
 */
export { TRIP_TIME_LABEL };
/** The header text for a trip time chart: the label, plus the loop note when each value is one full loop. */
export function tripTimeHeading(loop?: boolean, label: string = TRIP_TIME_LABEL): string {
  return `${label}${loop ? ' (one full loop)' : ''}`;
}
export const FULL_DAY_COLUMN_ROW = 'flex gap-px';
/** CIV-5526: the route card's compact sparkline bar (HeadwaySparkline), shared with the MCP pages' FigureTile so they match. */
export const CARD_BAR_SHAPE = 'w-[7px] rounded-full';
export const FULL_DAY_BAR_SHAPE = 'w-[40%] min-w-[7px] max-w-[24px] rounded-full';

/** CIV-3754: each hour's trip time bar split into coloured pieces, bottom first (the stretches of line a pattern adds). */
export type TripTimeStack = Record<number, { label: string; color: string; minutes: number }[]>;


/**
 * Picks up to three round values (two on a chart under 60px, with tighter spacing) whose bar would stand between minFraction and full height, spaced at
 * least minGapPx apart, tallest first. `fractionOf` maps a value to its bar height as a share of the chart.
 */
function pickTicks(candidates: number[], fractionOf: (value: number) => number, labelOf: (value: number) => string, height: number, minGapPx = height < 60 ? 16 : 24): AxisTick[] {
  const maxTicks = height < 60 ? 2 : 3;
  const ticks: AxisTick[] = [];
  let lastPx = Infinity;
  const ordered = candidates
    .map(value => ({ value, fraction: fractionOf(value) }))
    .filter(t => t.fraction <= 1.0001 && t.fraction * height >= minGapPx * 0.6)
    .sort((a, b) => b.fraction - a.fraction);
  for (const t of ordered) {
    const px = t.fraction * height;
    if (lastPx - px < minGapPx || ticks.length >= maxTicks) continue;
    ticks.push({ label: labelOf(t.value), fraction: Math.min(1, t.fraction) });
    lastPx = px;
  }
  return ticks;
}

/**
 * Trip time axis: round minute marks on the same from-zero scale the bars use (tripTimeBarHeight), so a
 * tick sits exactly at the top of a bar of that many minutes. `scaleMax` is the chart's full-height value.
 */
export function tripTimeAxisTicks(scaleMax: number, height: number): AxisTick[] {
  if (!(scaleMax > 0)) return [];
  return pickTicks([10, 15, 20, 30, 45, 60, 90, 120], m => m / scaleMax, runTimeAmount, height);
}

/**
 * Light y axis for a full-day chart: faint guide lines with a label to the left of the plot (the parent
 * leaves a gutter). A tick sits at the top of a bar whose value equals the tick. Place it over the bar
 * area; bars draw above it.
 */
export function AxisOverlay({ ticks, height, className = '' }: { ticks: AxisTick[]; height: number; className?: string }) {
  if (ticks.length === 0) return null;
  return (
    <div className={`absolute left-0 right-0 pointer-events-none ${className}`} style={{ height }} data-testid="full-day-axis">
      {ticks.map(tick => (
        <div key={tick.label} className="absolute left-0 right-0 border-t border-[var(--border-primary)] opacity-60" style={{ top: Math.round((1 - tick.fraction) * height) }}>
          <span className="absolute right-full top-0 -translate-y-1/2 pr-1 text-xs font-bold leading-none text-[var(--text-dim)] whitespace-nowrap">{tick.label}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * A small label and an hourly chart directly under the full-day frequency chart, the same height,
 * sharing its clock labels below both (CIV-510). The strip uses the chart's own
 * hour columns (same row, gap and bar shape), so each bar sits under its hour, and is scaled
 * from zero with the longest trip time at full height (tripTimeBarHeight). Hovering or tapping a bar
 * reports that hour through the chart's hover line; the hours with the longest trip time are drawn
 * darker. Renders nothing without data.
 */
export function TripTimeStrip({ series, label = TRIP_TIME_LABEL, height, hoveredHour, onHourHover, className = 'mt-3', labelClassName = '', barsClassName = 'mt-1', scaleMax, axis, above, bands, stackByHour }: {
  series: TripTimeSeries | null | undefined;
  label?: string;
  /** The bar area height: the frequency chart's own, so the two charts match. */
  height: number;
  hoveredHour?: number | null;
  onHourHover?: (hour: number | null) => void;
  /** Spacing overrides: the 2x2 grid names the column once and aligns the strip with the chart beside it. */
  className?: string;
  labelClassName?: string;
  barsClassName?: string;
  /** The full-height trip time when two strips share one scale (CIV-512); default this strip's own longest. */
  scaleMax?: number;
  /** Y-axis ticks drawn over the bars. */
  axis?: AxisTick[];
  /** Drawn between the label and the bars (the full-day grid's per-chart hover number). */
  above?: React.ReactNode;
  /** The full-day view's period bands behind the bars, as on the frequency chart beside it (CIV-1094). */
  bands?: boolean;
  /** CIV-3754: each hour's bar split into coloured pieces, bottom first; an hour without pieces keeps the plain bar. */
  stackByHour?: TripTimeStack;
}) {
  const values = series ? SPARKLINE_HOURS.map(h => series.byHour[h]).filter((v): v is number => v != null) : [];
  if (!series || values.length === 0) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const top = scaleMax != null && scaleMax > 0 ? Math.max(scaleMax, max) : max;
  return (
    <div className={className} data-testid="trip-time-strip">
      <div className={`text-left ${CHART_HEADING} ${labelClassName}`}>
        {tripTimeHeading(series.loop, label)}
      </div>
      {above}
      <div className={`relative ${barsClassName} ${bands ? 'pt-1' : ''}`}>
        {bands && <FullDayPeriodBands className="inset-x-0 top-1 bottom-0" />}
        <div className={`relative ${FULL_DAY_COLUMN_ROW} items-end`} onMouseLeave={() => onHourHover?.(null)}>
          {axis && <AxisOverlay ticks={axis} height={height} />}
          {SPARKLINE_HOURS.map(h => {
            const minutes = series.byHour[h];
            const hovered = hoveredHour === h && minutes != null;
            // Every hour at the longest trip time is drawn darker, so the chart shows them without a caption.
            const slowest = minutes != null && max > min && minutes === max;
            return (
              <div
                key={h}
                className="relative flex min-w-0 flex-1 items-end justify-center"
                style={{ height }}
                onMouseEnter={() => onHourHover?.(minutes != null ? h : null)}
                onClick={() => onHourHover?.(minutes != null ? h : null)}
              >
                {hovered && <div className="absolute inset-0 rounded-sm bg-[var(--bg-btn-hover)] pointer-events-none" />}
                {minutes != null && stackByHour?.[h]?.length ? (
                  <div
                    data-testid="trip-time-bar"
                    className={`relative ${FULL_DAY_BAR_SHAPE} flex flex-col-reverse overflow-hidden ${hovered ? 'opacity-100' : 'opacity-90'}`}
                    style={{ height: tripTimeBarHeight(minutes, top, height) }}
                  >
                    {stackByHour[h].map((piece, i) => (
                      <div key={`${piece.label}-${i}`} data-testid="trip-time-piece" style={{ height: `${(piece.minutes / minutes) * 100}%`, background: piece.color }} />
                    ))}
                  </div>
                ) : minutes != null ? (
                  <div
                    data-testid="trip-time-bar"
                    className={`relative ${FULL_DAY_BAR_SHAPE} bg-[var(--text-dim)] ${slowest ? 'opacity-100' : hovered ? 'opacity-75' : 'opacity-50'}`}
                    style={{ height: tripTimeBarHeight(minutes, top, height) }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
