import type { ReactNode } from 'react';
import { TRANSITION_INSTANT } from '../../styles';
import { FULL_DAY_COLUMN_ROW } from '../Interval/TripTimeStrip';

/**
 * CIV-5771 (Ryan, of the MCP usage tiles: "why do they look so different from the sparklines in the cards which is what i
 * asked for"): the route card sparkline's own column and bar, shared, so a count tile draws exactly what the card draws.
 * HeadwaySparkline and SparkTile both render through these; neither draws its own bar.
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
 * card sparkline's whole bar row, shared, so a tile has the card's columns, not only its bar. Every column is one card slot
 * wide: a row with fewer columns than `slots` (the card's 24 hours) leaves the earlier slots empty, so 14 days sit at the
 * card's spacing, ending at the right edge as the card's day does, instead of spreading 14 bars across the whole width.
 */
export function SparkColumns({ columns, height, slots = columns.length, listLabel, onHover, className = '' }: {
  columns: readonly SparkColumn[];
  height: number;
  slots?: number;
  /** Read as a list with this name (each column's `text`). */
  listLabel?: string;
  onHover?: (key: string | number | null) => void;
  className?: string;
}) {
  const empty = Math.max(0, slots - columns.length);
  return (
    <div role={listLabel ? 'list' : undefined} aria-label={listLabel} className={`${FULL_DAY_COLUMN_ROW} items-end ${className}`} onMouseLeave={onHover ? () => onHover(null) : undefined}>
      {Array.from({ length: empty }, (_, i) => <div key={`empty-${i}`} aria-hidden="true" className="flex-1 min-w-0" />)}
      {columns.map(c => (
        <div key={c.key} role={listLabel ? 'listitem' : undefined} className="flex-1 min-w-0 flex flex-col items-center" title={c.title} onMouseEnter={onHover ? () => onHover(c.key) : undefined}>
          {c.text && <span className="sr-only">{c.text}</span>}
          <SparkColumnBox height={height} hovered={c.hovered}>{c.bar}</SparkColumnBox>
        </div>
      ))}
    </div>
  );
}
