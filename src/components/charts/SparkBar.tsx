import type { ReactNode } from 'react';
import { TRANSITION_INSTANT } from '../../styles';
import { SPARKLINE_HOURS } from '../../../shared/config';
import { FULL_DAY_COLUMN_ROW } from '../Interval/TripTimeStrip';

/**
 * CIV-5771 (Ryan, of the MCP usage tiles: "why do they look so different from the sparklines in the cards which is what i
 * asked for"): the route card sparkline's own column and bar, shared, so a count tile draws exactly what the card draws.
 * HeadwaySparkline and FigureTile both render through these; neither draws its own bar.
 */

/** A bar's emphasis: the selected period, a lit (hovered) one, or the rest. */
export const SPARK_BAR_OPACITY = { active: 'opacity-90', lit: 'opacity-60', dim: 'opacity-40' } as const;

/** One column's box: the chart's height, the bar at its foot, and the hover highlight behind it. */
export function SparkColumnBox({ height, hovered = false, children }: { height: number; hovered?: boolean; children?: ReactNode }) {
  return (
    <div style={{ height }} className="relative flex items-end justify-center w-full">
      {hovered && <div data-testid="sparkline-hover-column" className="absolute inset-0 rounded-sm bg-[var(--bg-btn-hover)] pointer-events-none" />}
      {children}
    </div>
  );
}

/** One bar: its height and colour, the card's bar shape, full opacity while hovered. */
export function SparkBar({ height, color, shape, opacity, hovered = false }: { height: number; color: string; shape: string; opacity?: string; hovered?: boolean }) {
  return <div style={{ height, background: color }} className={`${shape} transition-[background,opacity] ${TRANSITION_INSTANT} ${hovered ? 'opacity-100' : opacity ?? ''}`} />;
}

/**
 * CIV-5976: the width of a row of `columns` bars spaced as the route card's are. The card's chart is 200px wide on a computer (measured on
 * TTC 7 and 35), an hour to a column with a 1px gap, so its bars almost touch however wide a tile is.
 */
const CARD_CHART_WIDTH = 200;
export const sparkRowWidth = (columns: number): number => Math.round(columns * CARD_CHART_WIDTH / SPARKLINE_HOURS.length);

/** One column of a spark row: its bar (a SparkBar, or the card's stacked or trips-only bar), its hover state and words. */
export interface SparkColumn {
  key: string | number;
  /** The bar, or nothing for a column with none (blank, as an hour with no trips is on the card). */
  bar?: ReactNode;
  hovered?: boolean;
  /** Hover text. */
  title?: string;
  /** Screen-reader words, for a row read as a list. */
  text?: string;
}

/**
 * CIV-5976 (Ryan, of the MCP analytics tiles: "Why do these still look different than the route card sparklines"): the route
 * card sparkline's whole bar row, shared, so a tile has the card's columns, not only its bar.
 */
export function SparkColumns({ columns, height, listLabel, onHover, className = '' }: {
  columns: readonly SparkColumn[];
  height: number;
  /** Read as a list with this name (each column's `text`). */
  listLabel?: string;
  onHover?: (key: string | number | null) => void;
  className?: string;
}) {
  return (
    <div role={listLabel ? 'list' : undefined} aria-label={listLabel} className={`${FULL_DAY_COLUMN_ROW} items-end ${className}`} onMouseLeave={onHover ? () => onHover(null) : undefined}>
      {columns.map(c => (
        <div key={c.key} role={listLabel ? 'listitem' : undefined} className="flex-1 min-w-0 flex flex-col items-center" title={c.title} onMouseEnter={onHover ? () => onHover(c.key) : undefined}>
          {c.text && <span className="sr-only">{c.text}</span>}
          <SparkColumnBox height={height} hovered={c.hovered}>{c.bar}</SparkColumnBox>
        </div>
      ))}
    </div>
  );
}
